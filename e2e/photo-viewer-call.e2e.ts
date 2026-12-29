/**
 * #photo-viewer-fix1 (แผน v52 ตรวจ #194): สายเข้าตอนเปิดรูปอยู่ — ตัวดูรูป (z-index 1000 วางที่ body) เคยบังจอรับสาย (z-index 90)
 * ต้อง: สายเข้า = ปิดรูปทันที · ปุ่มรับ/ปฏิเสธกดได้จริง · ขั้น history ของรูปถอยก่อน ไม่ดึงผู้ใช้ออกจากหน้าสาย
 * 1) ดูรูปในห้องอื่น → จอสายเข้า (IncomingCall) → รับ = ไปหน้าสายและอยู่ต่อ · __arenaBack ในสาย = "background"
 * 2) ดูรูปในห้องอื่น → ปฏิเสธ = อยู่ห้องเดิม ไม่มีขั้น history ค้าง
 * 3) ดูรูปใน DM ของคนที่โทรมา → จอสายในห้อง (DirectCall) → ปฏิเสธ = อยู่ห้องเดิม
 * Chromium + กล้อง/ไมค์จำลอง · คู่โทรแยก pc1 → pc2 (serial)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { pcDm: string; pcChannel: string };
const path = (room: string) => `/chat/c/${encodeURIComponent(room)}`;
const arenaBack = (p: Page) => p.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.() ?? "missing");
const layerState = (p: Page) => p.evaluate(() => (history.state as { __arenaLayer?: string } | null)?.__arenaLayer ?? null);

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "pc1" | "pc2", room: string) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: 344, height: 740 },
    hasTouch: true,
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
  });
  await ctx.addCookies([{ name: "lang", value: "en", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path(room)}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page };
}

/** ส่งรูป (ถ้าห้องยังไม่มี) แล้วแตะเปิด → ตัวดูรูปเปิดอยู่ + มีขั้น history ของรูป */
async function openPhoto(p: Page) {
  await p.waitForLoadState("networkidle");
  if ((await p.locator(".msg img.att").count()) === 0) {
    const png = Buffer.from(
      await p.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 400;
        c.height = 300;
        const g = c.getContext("2d")!;
        g.fillStyle = "#3a6";
        g.fillRect(0, 0, 400, 300);
        return c.toDataURL("image/png").split(",")[1];
      }),
      "base64",
    );
    const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
    await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "pc.png", mimeType: "image/png", buffer: png });
    await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
    expect((await up).status()).toBe(201);
    await expect(p.locator(".msg img.att").first()).toBeVisible({ timeout: 10_000 });
  }
  await p.getByTestId("photo-thumb").last().click();
  await expect(p.getByTestId("photo-viewer")).toBeVisible();
  expect(await layerState(p)).not.toBeNull();
}

/** ปุ่มกดได้จริง = อยู่บนสุด ณ จุดกลางปุ่ม (ไม่ถูกอะไรบัง) */
async function onTop(p: Page, sel: string) {
  return p.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  });
}

const call = async (caller: Page) => {
  const btn = caller.locator(".app-top button.ibtn-accent").first();
  await btn.click();
  await expect(caller.locator(".call-overlay")).toBeVisible();
};

test("ดูรูปในห้องอื่น → สายเข้า: รูปปิด จอรับสายอยู่บนสุด → รับ = อยู่หน้าสาย", async () => {
  const { pcDm, pcChannel } = data();
  const callee = await open("pc2", pcChannel);
  await openPhoto(callee.page);
  await callee.page.waitForTimeout(1500); // realtime (UserHub) ต่อแล้ว
  const caller = await open("pc1", pcDm);
  await call(caller.page);
  const ring = callee.page.locator(".ring-screen");
  await expect(ring).toContainText("Caller PC", { timeout: 8000 });
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  await expect.poll(() => layerState(callee.page)).toBeNull();
  expect(await onTop(callee.page, ".ring-screen .call-btn.ok")).toBe(true);
  expect(await onTop(callee.page, ".ring-screen .call-btn.end")).toBe(true);
  await ring.locator(".call-btn.ok").click();
  await expect.poll(() => decodeURIComponent(new URL(callee.page.url()).pathname), { timeout: 10_000 }).toBe(`/chat/c/${pcDm}`);
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("Calling", { timeout: 15_000 });
  // ย้อนกลับของรูปที่ถอยค้างต้องไม่ดึงออกจากหน้าสาย
  await callee.page.waitForTimeout(1500);
  expect(decodeURIComponent(new URL(callee.page.url()).pathname)).toBe(`/chat/c/${pcDm}`);
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  expect(await arenaBack(callee.page)).toBe("handled"); // จอโทรเต็ม = ย่อจอ (#call-minimize)
  await expect(callee.page.getByTestId("call-mini")).toBeVisible();
  expect(await arenaBack(callee.page)).toBe("background");
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ดูรูปในห้องอื่น → สายเข้า → ปฏิเสธ = อยู่ห้องเดิม ไม่มีขั้น history ค้าง", async () => {
  const { pcDm, pcChannel } = data();
  const callee = await open("pc2", pcChannel);
  const before = await callee.page.evaluate(() => history.length);
  await openPhoto(callee.page);
  await callee.page.waitForTimeout(1500);
  const caller = await open("pc1", pcDm);
  await call(caller.page);
  const ring = callee.page.locator(".ring-screen");
  await expect(ring).toBeVisible({ timeout: 8000 });
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  expect(await onTop(callee.page, ".ring-screen .call-btn.end")).toBe(true);
  await ring.locator(".call-btn.end").click();
  await expect(ring).toHaveCount(0);
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect(decodeURIComponent(new URL(callee.page.url()).pathname)).toBe(`/chat/c/${pcChannel}`);
  await expect.poll(() => layerState(callee.page)).toBeNull();
  // ปุ่มย้อนกลับครั้งถัดไปไม่ได้ไปปิดรูปที่ไม่มีแล้ว (ขั้นที่รูปเพิ่มถอยแล้ว · ขั้นที่เหลือเป็นของหน้าเดิม)
  expect(await arenaBack(callee.page)).toBe("");
  expect(await callee.page.evaluate(() => history.length)).toBeGreaterThanOrEqual(before);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ดูรูปใน DM ของคนที่โทรมา → จอสายในห้องอยู่บนสุด → ปฏิเสธ = อยู่ห้องเดิม", async () => {
  const { pcDm } = data();
  const callee = await open("pc2", pcDm);
  await openPhoto(callee.page);
  await callee.page.waitForTimeout(1500);
  const caller = await open("pc1", pcDm);
  await call(caller.page);
  const overlay = callee.page.locator(".call-overlay");
  await expect(overlay).toBeVisible({ timeout: 8000 });
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  await expect.poll(() => layerState(callee.page)).toBeNull();
  const decline = overlay.locator(".call-btn.end").first();
  expect(await onTop(callee.page, ".call-overlay .call-btn.end")).toBe(true);
  await decline.click();
  await expect(overlay).toHaveCount(0, { timeout: 10_000 });
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect(decodeURIComponent(new URL(callee.page.url()).pathname)).toBe(`/chat/c/${pcDm}`);
  await expect(callee.page.locator(".composer textarea")).toBeVisible();
  await caller.ctx.close();
  await callee.ctx.close();
});
