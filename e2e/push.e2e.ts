/** #esport-discordlike PR-A: หน้าแจ้งเตือน 384px × 5 ภาษา (ไม่ขอสิทธิ์เอง) · ปิดเสียงแชท (คอม = กระดิ่งหัวแชท · มือถือ = เมนู ⋯) */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`หน้าแจ้งเตือน 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    let asked = false;
    await page.exposeFunction("__asked", () => (asked = true));
    await page.addInitScript(() => {
      const N = window.Notification as unknown as { requestPermission?: () => Promise<string> };
      if (N?.requestPermission) N.requestPermission = () => ((window as unknown as { __asked: () => void }).__asked(), Promise.resolve("default"));
    });
    await page.goto("/settings/notifications");
    await expect(page.locator("[data-guide=push]")).toBeVisible();
    await page.waitForTimeout(500);
    expect(asked).toBe(false); // ไม่ขอสิทธิ์จนกว่าผู้ใช้จะกด
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await ctx.close();
  });
}

for (const [w, h] of [[1366, 768], [375, 812]] as const) {
  test(`ปิดเสียงแชท ${w}`, async ({ browser, browserName }) => {
    // สถานะปิดเสียงเก็บต่อผู้ใช้ → ทดสอบการบันทึกเฉพาะ Chromium (เบราว์เซอร์อื่นรันพร้อมกันด้วยผู้ใช้เดียวกัน)
    test.skip(browserName !== "chromium", "state ร่วมกันข้ามเบราว์เซอร์");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/nok.json` });
    const page = await ctx.newPage();
    await page.goto(dm());
    await page.waitForSelector(".composer textarea");
    if (w >= 420) {
      const bell = page.locator(".chat header button.hdr-mute");
      const before = await bell.getAttribute("aria-pressed");
      await Promise.all([page.waitForResponse((r) => r.url().includes("/chat/api/push/mutes/")), bell.click()]);
      await expect(bell).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
    } else {
      await expect(page.locator(".chat header button.hdr-mute")).toBeHidden();
      await page.locator(".chat header button[aria-expanded]").last().click();
      await Promise.all([page.waitForResponse((r) => r.url().includes("/chat/api/push/mutes/")), page.locator(".menu-pop .menu-mute").click()]);
    }
    await page.reload();
    await page.waitForSelector(".composer textarea");
    expect(await page.locator(".chat header button.hdr-mute").getAttribute("aria-pressed")).toBe(w >= 420 ? "true" : "false");
    await ctx.close();
  });
}

