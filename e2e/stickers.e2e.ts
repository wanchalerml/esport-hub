/** #esport-anim-stickers: ตัวเลือกสติกเกอร์ 384px × 5 ภาษา · ส่ง/เล่น · ลดการเคลื่อนไหว = ภาพนิ่ง */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
// ทุกภาษาส่งเข้ากลุ่มเดียวกัน → รันทีละข้อ ("สติกเกอร์ล่าสุด" ไม่ชนกัน)
test.describe.configure({ mode: "serial" });
const room = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { group: string }).group)}`;

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`สติกเกอร์ 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    await page.goto(room());
    await page.locator(".composer button:has(svg[data-icon^=sticker])").click();
    const picker = page.locator(".stk-picker");
    await expect(picker.locator(".stk-tabs button")).toHaveCount(3); // Starter + Arena Hype + Vibes (ยังไม่มีล่าสุด)
    await picker.locator(".stk-tabs button", { hasText: "Arena Hype" }).click();
    await expect(picker.locator(".stk-grid img").first()).toHaveAttribute("src", /\/still\//);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    // ค้นหา (คำค้นทุกภาษา)
    await picker.locator("input[type=search]").fill("lag");
    await expect(picker.locator(".stk-grid button")).toHaveCount(2); // starter lag + hype lag
    await picker.locator('.stk-grid button[aria-label="Lag"]').click();
    const last = page.locator(".msg .stk-play").last();
    await expect(last).toBeVisible();
    await expect(last.locator("img")).toHaveAttribute("src", /\/stickers\/hype\/lag\.svg\?p=1/);
    // แตะเล่นใหม่ (รอข้อความยืนยันจาก server ก่อน — ข้อความอาจ render ใหม่ 1 ครั้ง)
    await expect(async () => {
      await last.click();
      await expect(last.locator("img")).toHaveAttribute("src", /\?p=[2-9]/, { timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    // ใช้ล่าสุด
    await page.locator(".composer button:has(svg[data-icon^=sticker])").click();
    await expect(page.locator(".stk-tabs button[aria-selected=true]")).toHaveCount(1);
    await ctx.close();
  });
}

test("ลดการเคลื่อนไหว: สติกเกอร์ในข้อความเป็นภาพนิ่ง", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json`, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(room());
  await page.locator(".composer button:has(svg[data-icon^=sticker])").click();
  await page.locator(".stk-picker input[type=search]").fill("trophy");
  await page.locator(".stk-grid button").first().click();
  await expect(page.locator(".msg .stk-play img").last()).toHaveAttribute("src", /\/still\//);
  await ctx.close();
});
