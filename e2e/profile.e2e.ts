/** #esport-profile: หน้าตั้งค่าแบ่งหัวข้อ (มือถือ = รายการ · คอม = แถบซ้าย) · แก้แนะนำตัว/สถานะ · ดูแบบที่คนอื่นเห็น · 5 ภาษา */
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
test.describe.configure({ mode: "serial" });

for (const [size, viewport] of [["375", { width: 375, height: 812 }], ["1366", { width: 1366, height: 768 }]] as const) {
  for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
    test(`ตั้งค่าโปรไฟล์ ${size} ${locale}`, async ({ browser, browserName }) => {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport, storageState: `${STATE}/nok.json` });
      await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
      const page = await ctx.newPage();
      await page.goto("/settings");
      // โปรไฟล์อยู่บนสุดของหน้า Settings (#esport-profile-2) · รายการหัวข้ออื่นอยู่ด้านล่าง
      await expect(page.locator("button.avatar-btn")).toBeVisible();
      await expect(page.locator(".settings-more .settings-link")).toHaveCount(7); // ไม่มีหมวดเกม (#chat-simple) · มี ผู้ช่วย AI (#esport-ai-assistant) + แจ้งปัญหา (#report-problem)
      await expect(page.locator(".settings-nav.rail")).toBeVisible({ visible: viewport.width >= 1024 });
      const bio = `bio ${locale} ${size}`;
      await page.fill("textarea[name=bio]", bio);
      await page.fill("input[name=status_text]", "ranked");
      await page.locator("form:has(textarea[name=bio]) button.btn-primary").click();
      await expect(page.locator("[role=status]")).toContainText("✓");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.locator('a[href$="?as=public"]').click();
      // บันทึกจริงตรวจเฉพาะ Chromium (3 เบราว์เซอร์รันพร้อมกันเขียนบัญชีเดียวกัน → ค่าทับกัน)
      if (browserName === "chromium") await expect(page.locator("main")).toContainText(bio);
      else await expect(page.locator("main")).toContainText("ranked");
      await ctx.close();
    });
  }
}
