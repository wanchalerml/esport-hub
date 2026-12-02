/** #open-source-todo: ลิงก์ซอร์สโค้ด (AGPL-3.0 ข้อ 13) เห็นได้ที่หน้าแรก + ช่วยเหลือ · 384px · 5 ภาษา */
import { expect, test } from "@playwright/test";

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`ลิงก์ Source ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 } });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    for (const path of ["/", "/help"]) {
      await page.goto(path);
      const a = page.locator('a[href="https://github.com/wanchalerml/esport-hub"]');
      await expect(a).toBeVisible();
      await expect(a).toContainText("AGPL-3.0");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    if (locale === "th") {
      await page.goto("/");
      await page.screenshot({ path: "docs/review/source-link-384.png" });
    }
    await ctx.close();
  });
}
