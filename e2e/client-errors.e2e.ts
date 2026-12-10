/**
 * #client-error-log — ส่งเสียงไม่สำเร็จ (จำลอง 415) → หน้าเว็บส่ง error เข้า /chat/api/client-errors เอง (รหัส/MIME/ขนาด ไม่มีเนื้อเสียง)
 * → แอดมินเห็นยอดรายวันตามรหัส · window.onerror/unhandledrejection ก็ส่ง (ชนิด error + ตำแหน่งไฟล์ ไม่มีข้อความ)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/client-errors";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };

let fakeMic: Browser | null = null;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง — Chromium");
  fakeMic = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => fakeMic?.close());

async function page(who: string, w = 384, h = 830) {
  const ctx = await fakeMic!.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/${who}.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  return { ctx, page: await ctx.newPage() };
}

test("ส่งเสียงไม่สำเร็จ → log รหัส+MIME+ขนาด อัตโนมัติ (ไม่มีเนื้อเสียง) → แอดมินเห็นยอดรายวัน", async () => {
  const { ctx, page: p } = await page("nok");
  // เซิร์ฟเวอร์ปัดไฟล์เสียง (แบบบั๊ก #voice-msg-fail)
  await p.route("**/api/files?*voice=1*", (r) => r.fulfill({ status: 415, contentType: "application/json", body: JSON.stringify({ error: "file_type_not_allowed" }) }));
  await p.goto(`${BASE}/chat/c/${encodeURIComponent(data().dm)}`);
  await p.waitForSelector(".composer textarea");
  const logged = p.waitForRequest((r) => r.url().includes("/api/client-errors") && r.method() === "POST");
  const mic = (await p.locator(".mic-btn").boundingBox())!;
  await p.mouse.move(mic.x + mic.width / 2, mic.y + mic.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(1600);
  await p.mouse.up();
  const req = await logged;
  const body = req.postDataJSON() as Record<string, unknown>;
  expect(body).toMatchObject({ area: "voice", code: "file_type_not_allowed", page: expect.stringMatching(/^\/chat\/c\//) });
  expect(String(body.mime)).toMatch(/^audio\//);
  expect(Number(body.size)).toBeGreaterThan(0);
  // ไม่มีเนื้อหา: ฟิลด์ตามรายการเท่านั้น
  expect(Object.keys(body).sort()).toEqual(["app_version", "area", "code", "mime", "page", "size", "src", "status"]);
  expect((await req.response())?.status()).toBe(200);
  await expect(p.locator(".voice-retry")).toBeVisible(); // ผู้ใช้ยังกดส่งซ้ำได้
  await ctx.close();

  // แอดมิน (nok) เห็นยอดรายวัน
  const a = await page("nok", 1280, 900);
  const daily = (await (await a.page.request.get(`${BASE}/chat/api/admin/client-errors`)).json()) as { area: string; code: string; n: number; users: number; top_mime: string | null }[];
  const row = daily.find((d) => d.area === "voice" && d.code === "file_type_not_allowed");
  expect(row?.n).toBeGreaterThanOrEqual(1);
  expect(row?.top_mime).toMatch(/^audio\//);
  await a.page.goto(`${BASE}/chat/admin`);
  const box = a.page.getByTestId("client-errors");
  await expect(box.locator("tr", { hasText: "file_type_not_allowed" }).first()).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await box.screenshot({ path: `${SHOTS}/admin-table-1280.png` });
  // มือถือ: ตารางเลื่อนในกล่อง ไม่ล้นจอ
  await a.page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await a.ctx.close();
});

test("window.onerror / unhandledrejection → ส่งแค่ชนิด error + ไฟล์:บรรทัด (ไม่ส่งข้อความ error)", async () => {
  const { ctx, page: p } = await page("ton");
  await p.goto(`${BASE}/chat/home`);
  await p.waitForLoadState("networkidle");
  const reqs: Record<string, unknown>[] = [];
  p.on("request", (r) => {
    if (r.url().includes("/api/client-errors")) reqs.push(r.postDataJSON() as Record<string, unknown>);
  });
  await p.evaluate(() => {
    setTimeout(() => {
      throw new TypeError("secret 0812345678 token=abc");
    }, 0);
    void Promise.reject(new RangeError("private note"));
  });
  await expect.poll(() => reqs.length, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  const codes = reqs.map((r) => r.code);
  expect(codes).toContain("js:typeerror");
  expect(codes).toContain("unhandled:rangeerror");
  const all = JSON.stringify(reqs);
  for (const bad of ["secret", "0812345678", "token=abc", "private note"]) expect(all).not.toContain(bad);
  await ctx.close();
});
