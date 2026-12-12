/**
 * #lao-record-verify (superapp-100) — หน้าอัดเสียงลาวด้วยลิงก์เชิญเท่านั้น · ผู้อ่าน ≥ 18 + ยินยอม · อ่านประโยค → ถอด → ถูก/แก้คำ
 * → เข้าชุดทดสอบลาวทันที · แอดมินสุ่มตรวจ (เทสตั้ง spot rate = 1) · ภาพ 360/1280 → docs/review/lao-record-verify
 */
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/lao-record-verify";
test.describe.configure({ mode: "serial" });

let fakeMic: Browser | null = null;
let link = "";
test.afterAll(async () => fakeMic?.close());

async function open(b: Browser, who: string, path: string, width: number, locale: string) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 800 }, storageState: `${STATE}/${who}.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  const page = await ctx.newPage();
  await page.goto(path.startsWith("http") ? path : `${BASE}${path}`);
  return { ctx, page };
}
async function hold(p: Page, ms: number) {
  const box = (await p.locator(".lab-rec .mic-btn").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const progress = (p: Page) => p.getByTestId("lab-progress").getAttribute("aria-valuenow");

test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
  fakeMic = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});

test("แอดมินสร้างลิงก์เชิญ (เห็น token ครั้งเดียว) · ไม่ใช่แอดมิน = 403 · ลิงก์ผิด = หน้าไม่พบ", async () => {
  const a = await open(fakeMic!, "nok", "/admin/stt-pairs", 1280, "th");
  const box = a.page.getByTestId("lab-invites");
  await box.scrollIntoViewIfNeeded();
  await a.page.getByTestId("lab-invite-label").fill("ผู้อ่านลาว ชุด 1");
  await a.page.getByTestId("lab-invite-create").click();
  link = (await a.page.getByTestId("lab-invite-link").textContent())!.trim();
  expect(link).toMatch(/\/chat\/voice-lab\/[A-Za-z0-9_-]{22}$/);
  await expect(box.getByTestId("lab-invite")).not.toHaveCount(0);
  await box.screenshot({ path: `${SHOTS}/invite-1280.png` });
  await a.page.reload();
  await expect(a.page.getByTestId("lab-invite-link")).toHaveCount(0); // token ไม่แสดงซ้ำ
  await a.ctx.close();
  const l = await open(fakeMic!, "lab", "/voice-lab/xxxxxxxxxxxxxxxxxxxxxx", 360, "lo");
  await expect(l.page.getByTestId("lab-invalid")).toBeVisible();
  expect((await l.page.request.get(`${BASE}/chat/api/admin/voice-lab/invites`)).status()).toBe(403);
  await l.ctx.close();
});

test("ผู้อ่าน: ยินยอม + ≥18 → อ่าน → ถูก → ประโยคถัดไป → แก้คำ → ความคืบหน้า 2/40", async () => {
  const s = await open(fakeMic!, "lab", link, 360, "lo");
  await expect(s.page.getByTestId("lab-consent")).toBeVisible();
  await expect(s.page.getByTestId("lab-agree")).toBeDisabled();
  expect(await noHScroll(s.page)).toBe(true);
  await s.page.screenshot({ path: `${SHOTS}/consent-360.png`, fullPage: true });
  await s.page.getByTestId("lab-age").check();
  await s.page.getByTestId("lab-agree").click();
  await expect(s.page.getByTestId("lab")).toBeVisible();
  expect(await progress(s.page)).toBe("0");
  const first = await s.page.getByTestId("lab-line").getAttribute("data-id");
  await hold(s.page, 1600);
  await expect(s.page.getByTestId("lab-heard")).toContainText("[stt]");
  expect(await noHScroll(s.page)).toBe(true);
  await s.page.screenshot({ path: `${SHOTS}/heard-360.png`, fullPage: true });
  await s.page.getByTestId("lab-correct").click();
  await expect.poll(() => progress(s.page)).toBe("1");
  await expect(s.page.getByTestId("lab-line")).not.toHaveAttribute("data-id", first!);
  await hold(s.page, 1600);
  await s.page.getByTestId("lab-fix").click();
  await s.page.getByTestId("lab-fix-input").fill("ສະບາຍດີ ທຸກຄົນ");
  await s.page.screenshot({ path: `${SHOTS}/fix-360.png`, fullPage: true });
  await s.page.getByTestId("lab-fix-save").click();
  await expect.poll(() => progress(s.page)).toBe("2");
  await s.ctx.close();
  const w = await open(fakeMic!, "lab", link, 1280, "lo");
  await expect(w.page.getByTestId("lab")).toBeVisible();
  expect(await progress(w.page)).toBe("2");
  await hold(w.page, 1600);
  await expect(w.page.getByTestId("lab-heard")).toBeVisible();
  await w.page.screenshot({ path: `${SHOTS}/heard-1280.png`, fullPage: true });
  await w.page.getByTestId("lab-retake").click(); // ทิ้งร่าง
  await expect(w.page.getByTestId("lab-heard")).toHaveCount(0);
  await w.ctx.close();
});

test("แอดมิน: แท็บสุ่มตรวจเห็นคู่จากหน้าอัด (ป้าย lab + รหัสประโยค) · ตรวจแล้วออกจากแท็บ", async () => {
  for (const width of [360, 1280]) {
    const a = await open(fakeMic!, "nok", "/admin/stt-pairs", width, "th");
    await a.page.getByTestId("stt-tab-spot").click();
    await expect(a.page.getByTestId("stt-tab-spot")).toHaveAttribute("aria-pressed", "true");
    const labPairs = a.page.getByTestId("stt-pair").filter({ has: a.page.getByTestId("stt-pair-lab") });
    await expect(labPairs).not.toHaveCount(0);
    expect(await noHScroll(a.page)).toBe(true);
    await a.page.screenshot({ path: `${SHOTS}/admin-spot-${width}.png`, fullPage: true });
    if (width === 1280) {
      const n = await labPairs.count();
      await labPairs.first().getByTestId("stt-pair-approve").click();
      await expect(labPairs).toHaveCount(n - 1);
    }
    await a.ctx.close();
  }
});
