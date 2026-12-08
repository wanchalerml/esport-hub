/**
 * #arena-no-age-step-ก (Kelvin 8 ธ.ค.): ไม่ถามวันเกิดทุกเส้นทาง — ใต้ปุ่มเข้าสู่ระบบมีบรรทัดยืนยันอายุ 13+
 * (ต่ำกว่า 20 ได้รับความยินยอมผู้ปกครองแล้ว) + ยอมรับข้อกำหนด/นโยบายความเป็นส่วนตัว (ลิงก์เดิม) · ครบ 6 ภาษา · หน้าจากลิงก์เชิญด้วย
 */
import { expect, test } from "@playwright/test";

const BASE = "https://localhost:8790";
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;

for (const lang of LOCALES) {
  test(`/login ${lang}: บรรทัดยืนยันอายุใต้ปุ่ม + ลิงก์ข้อกำหนด/นโยบาย`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th", "ภาษาอื่นตรวจใน chromium");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/chat/login`);
    const line = page.getByTestId("age-line");
    await expect(line).toBeVisible();
    await expect(line).toContainText("13");
    await expect(line).toContainText("20");
    await expect(line.locator('a[href="/chat/terms"]')).toHaveCount(1);
    await expect(line.locator('a[href="/chat/privacy"]')).toHaveCount(1);
    expect(await line.innerText()).not.toMatch(/\{terms\}|\{privacy\}/);
    // อยู่ใต้ปุ่มเข้าสู่ระบบ
    const btn = await page.locator("form button.btn-primary").boundingBox();
    const box = await line.boundingBox();
    expect(box!.y).toBeGreaterThan(btn!.y);
    // ไม่มีช่องถามวันเกิดในหน้า login
    await expect(page.locator("input[type=date]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `docs/review/no-age/login-${lang}-384-${browserName}.png` });
    await ctx.close();
  });
}

test("ลิงก์เชิญ (ยังไม่ล็อกอิน): บรรทัดยืนยันอายุใต้ปุ่มตอบรับ", async ({ browser, browserName }) => {
  const owner = await browser.newContext({ ignoreHTTPSErrors: true, storageState: ".e2e/state/invowner.json" });
  const token = (await (await owner.request.get(`${BASE}/chat/api/friends`)).json()).link.token as string;
  await owner.close();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat/f/${token}`);
  await expect(page.getByTestId("invite-accept")).toBeVisible();
  await expect(page.getByTestId("age-line")).toContainText("13");
  await page.screenshot({ path: `docs/review/no-age/invite-th-384-${browserName}.png` });
  await page.getByTestId("invite-accept").click();
  await page.waitForURL((u) => u.pathname === "/chat/login");
  await expect(page.getByTestId("age-line")).toBeVisible();
  await ctx.close();
});
