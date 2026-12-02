/** #esport-translate: แชทไทย ↔ เกาหลี/จีน/ลาว/อังกฤษ (AI จำลอง AI_MOCK=1) · 384px · ปุ่มแปล · ป้ายแปลอัตโนมัติ · ดูต้นฉบับ · ผู้ส่งเห็นต้นฉบับ */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;
const MSGS = [
  ["ko", "같이 게임하자 오늘 밤"],
  ["zh", "我们今晚一起玩吧"],
  ["lo", "ມື້ນີ້ໄປຫຼິ້ນເກມກັນບໍ"],
  ["en", "lets play ranked tonight"],
] as const;

test("แปลข้อความภาษาอื่นเป็นภาษา UI ผู้อ่าน (ไทย) · 384px", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ส่งข้อความจริง (state ร่วม) — ตรวจหน้าตาในเบราว์เซอร์อื่นผ่าน responsive");
  const tag = Date.now().toString(36);
  const sender = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ton.json` });
  const sp = await sender.newPage();
  await sp.goto(dm());
  await sp.waitForSelector(".composer textarea");
  for (const [, text] of MSGS) {
    await sp.fill(".composer textarea", `${text} ${tag}`);
    await sp.locator(".composer form button[type=submit]").click();
    await expect(sp.locator(".bubble", { hasText: tag }).last()).toContainText(text);
  }
  // ผู้ส่งเห็นต้นฉบับของตัวเอง ไม่มีปุ่มแปล
  await expect(sp.locator(".msg.mine .tr-bar")).toHaveCount(0);

  const reader = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
  await reader.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }]);
  const rp = await reader.newPage();
  await rp.goto(dm());
  await rp.waitForSelector(".composer textarea");
  for (const [lang, text] of MSGS) {
    const bubble = rp.locator(".msg", { hasText: `${text} ${tag}` }).last();
    await bubble.locator(".tr-link").click();
    await expect(bubble).toContainText(`[th] ${text}`);
    await expect(bubble.locator(".tr-tag")).toBeVisible();
    expect(lang.length).toBe(2);
    await bubble.locator(".tr-link").click(); // ดูต้นฉบับ
    await expect(bubble.locator(".text")).not.toContainText("[th]");
  }
  expect(await rp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await rp.screenshot({ path: "test-results/translate-384.png" });
  await sender.close();
  await reader.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`สวิตช์แปลอัตโนมัติ 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    await page.goto(dm());
    await page.waitForSelector(".composer textarea");
    await expect(page.locator(".tr-auto input")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await ctx.close();
  });
}
