/** #ui-refresh-chat (issue #241) ขั้น 2.1 — ตั้งค่า + โปรไฟล์: ไม่ล้น 320–1280 × ตัวหนังสือ 100/200% × 6 ภาษา · ไล่สีไม่เกิน 1 ปุ่มต่อหน้า · สวิตช์ใช้คีย์บอร์ดได้ ≥ 44px */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const BASE = "https://localhost:8790";
const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { ccFriendId: string };
const WIDTHS = [320, 360, 390, 768, 1280];
/** หน้า → จำนวนปุ่มไล่สีที่ต้องมี (บัญชี = ไม่มีปุ่มหลัก) */
const PAGES: [string, number][] = [
  ["/settings", 1], ["/settings/profile", 1], ["/settings/privacy", 1], ["/settings/notifications", 0], ["/settings/language", 1],
  ["/settings/account", 0], ["/settings/safety", 1], ["/settings/report", 1], ["/settings/assistant", 1],
];
const open = async (browser: Browser, lang: string, theme: "light" | "dark" = "light") => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: `${STATE}/nok.json` });
  if (theme === "dark") await darkTheme(ctx);
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return { ctx, page: await ctx.newPage() };
};
const bigText = (page: Page, f: number) =>
  page.evaluate((f) => {
    const els = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => !(e instanceof SVGElement));
    const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => e.style.setProperty("font-size", `${sizes[i] * f}px`, "important"));
  }, f);
const heroes = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>("a, button")].filter((e) => e.checkVisibility() && /34, 211, 238/.test(getComputedStyle(e).backgroundImage)).length);

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`${lang}: ตั้งค่าทุกหัวข้อ + โปรไฟล์เพื่อน ไม่ล้น 320–1280 · ตัวหนังสือ 100/200%`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th" && lang !== "vi", "WebKit/Firefox ตรวจไทยกับเวียดนาม (คำยาวสุด)");
    const { ctx, page } = await open(browser, lang);
    const bad: string[] = [];
    for (const [path] of [...PAGES, [`/u/${data().ccFriendId}`, 1]] as const) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`${BASE}/chat${path}`);
      await page.locator(".settings-body, .act-list").first().waitFor();
      for (const f of [1, 2]) {
        if (f === 2) await bigText(page, 2);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (over > 1) bad.push(`${path} ${width}px ${f * 100}% +${over}`);
        }
      }
    }
    expect(bad).toEqual([]);
    await ctx.close();
  });
}

test("ปุ่มไล่สีไม่เกิน 1 ปุ่มต่อหน้า · เมนูตั้งค่ามีแผ่นไอคอนครบทุกแถว", async ({ browser }) => {
  const { ctx, page } = await open(browser, "th");
  for (const [path, n] of [...PAGES, [`/u/${data().ccFriendId}`, 1]] as const) {
    await page.goto(`${BASE}/chat${path}`);
    await page.locator(".settings-body, .act-list").first().waitFor();
    if (n) await expect.poll(() => heroes(page), { message: path }).toBe(n);
    else expect(await heroes(page), path).toBeLessThanOrEqual(1); // แจ้งเตือน: มีปุ่มเปิดแจ้งเตือนเมื่อเบราว์เซอร์รองรับ
  }
  await page.goto(`${BASE}/chat/settings`);
  // มี loading.tsx: แถวมากับกล่องซ่อนก่อน แล้ว React ค่อยสลับขึ้นแสดง → รอให้เห็นก่อนวัด
  await page.locator(".settings-nav:not(.rail) .settings-link").first().waitFor();
  for (const row of await page.locator(".settings-nav:not(.rail) .settings-link").all()) {
    await expect(row.locator(".ic-tile svg")).toHaveCount(1);
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await ctx.close();
});

for (const scheme of ["light", "dark"] as const) {
  test(`สวิตช์ ${scheme}: แตะทั้งแถว ≥ 44px · กด Space ได้ · เปิดกับปิดต่างกันชัด`, async ({ browser }) => {
    const { ctx, page } = await open(browser, "th", scheme);
    await page.goto(`${BASE}/chat/settings/notifications`);
    const box = page.getByTestId("push-blip"); // เก็บในเครื่อง ไม่แตะข้อมูลบัญชีที่เทสต์อื่นใช้
    const row = page.locator("label.check", { has: box });
    await row.waitFor(); // หน้ามี loading.tsx: รอสลับขึ้นแสดงก่อนวัด
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const bg = () => box.evaluate((e) => getComputedStyle(e).backgroundColor);
    await expect(async () => {
      if (!(await box.isChecked())) await box.check();
      await box.focus();
      await page.keyboard.press("Space");
      await expect(box).not.toBeChecked({ timeout: 500 });
    }).toPass();
    await page.waitForTimeout(300);
    const off = await bg();
    await row.click({ position: { x: 10, y: 20 } });
    await expect(box).toBeChecked();
    await expect.poll(bg).not.toBe(off);
    await ctx.close();
  });
}
