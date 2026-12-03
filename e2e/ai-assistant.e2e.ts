/**
 * #esport-ai-assistant — ผู้ช่วย AI (mock): เปลี่ยนชื่อ · ตั้งชื่อเอง · ความจำ (ยินยอมก่อน → จำ → ลืม/ลบ) · คนอื่นไม่เห็น
 * (ผู้เยาว์ปิดความจำ: ทดสอบใน test/ai-assistant.test.ts — E2E ไม่มีบัญชีผู้เยาว์ที่ใช้งานได้)
 */
import { mkdirSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/ai-assistant";
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  browser = await chromium.launch();
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

async function open(who: "qa" | "nok", path: string, locale = "th") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json` });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
async function ask(p: Page, q: string) {
  const n = await p.locator('.support-msg[data-role="ai"]:not(.streaming)').count();
  await p.fill(".composer textarea", q);
  await p.locator('.composer button[type="submit"]').click();
  await expect(p.locator('.support-msg[data-role="ai"]:not(.streaming)')).toHaveCount(n + 1, { timeout: 10_000 });
  return p.locator('.support-msg[data-role="ai"]:not(.streaming)').last();
}

test("ชื่อใหม่ \"ผู้ช่วย AI\" ในรายการแชท · ตั้งชื่อผู้ช่วย → หัวแชท + AI แทนตัวเองด้วยชื่อนั้น", async () => {
  const { ctx, page } = await open("qa", "/home");
  await expect(page.locator('[data-testid="support-row"]')).toContainText("ผู้ช่วย AI");
  await page.goto(`${BASE}/settings/assistant`);
  await page.fill('[data-testid="assistant-settings"] input:not([type])', "Mochi");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator('[data-testid="assistant-name"]')).toHaveText("Mochi");
  // ชื่อแอบอ้างแอดมิน = ไม่ได้
  await page.fill('[data-testid="assistant-settings"] input:not([type])', "แอดมิน");
  await page.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.locator('[data-testid="assistant-settings"] .err')).toHaveText("ใช้ชื่อนี้ไม่ได้");
  await page.goto(`${BASE}/support`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  await expect(page.locator(".app-title")).toContainText("Mochi");
  await expect(await ask(page, "สวัสดี")).toContainText("Mochi");
  await page.screenshot({ path: `${SHOTS}/named-384.png` });
  await ctx.close();
});

test("ความจำ: ยินยอมก่อนเปิด → จำชื่อเล่น → จำได้ → \"ลืมเรื่อง…\" → ลบทั้งหมด · คนอื่นไม่เห็น", async () => {
  const { ctx, page } = await open("qa", "/settings/assistant");
  await page.locator('[data-testid="memory-toggle"]').click();
  await expect(page.locator('[data-testid="memory-consent"]')).toContainText("Anthropic");
  await page.screenshot({ path: `${SHOTS}/consent-384.png` });
  await page.locator('[data-testid="memory-consent"] button').click();
  await expect(page.locator('[data-testid="memory-toggle"]')).toBeChecked();
  await page.goto(`${BASE}/support`);
  await ask(page, "ชื่อเล่นของผมคือ ต้น");
  await expect(await ask(page, "จำได้ไหมผมชื่ออะไร")).toContainText("ต้น");
  await page.goto(`${BASE}/settings/assistant`);
  await expect(page.locator(".memory-note")).toContainText("เรียกผู้ใช้ว่า ต้น");
  await page.screenshot({ path: `${SHOTS}/memory-384.png` });
  // คนอื่นไม่เห็นความจำของ qa
  const other = await open("nok", "/settings/assistant");
  await expect(other.page.locator(".memory-note")).toHaveCount(0);
  await other.ctx.close();
  // ลืมในแชท
  await page.goto(`${BASE}/support`);
  await expect(await ask(page, "ลืมเรื่อง ต้น")).toContainText("ลืม");
  await page.goto(`${BASE}/settings/assistant`);
  await expect(page.locator(".memory-note")).toHaveCount(0);
  await ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`ตั้งค่าผู้ช่วย AI 384px ${locale}`, async () => {
    const { ctx, page } = await open("qa", "/settings/assistant", locale);
    await expect(page.locator('[data-testid="assistant-memory"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/settings-${locale}-384.png`, fullPage: true });
    await ctx.close();
  });
}
