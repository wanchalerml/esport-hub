/** #arena-wa-mode: ?app=superapp = ธีม Arena + หน้าแรกแชทแบบ WhatsApp (DM + กลุ่ม) · ไม่มี ?app = เว็บเดิมทุกอย่าง */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };
const VIEW = { width: 384, height: 830 };
const bg = () => getComputedStyle(document.body).backgroundColor;

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`โหมด Super Apps 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    await page.goto("/home?app=superapp");
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    expect(await page.evaluate(bg)).toBe("rgb(24, 24, 24)");
    // DM + กลุ่ม เท่านั้น · มีค้นหา + ปุ่มแชทใหม่ · ไม่มีแท็บเซิร์ฟเวอร์/เกม · ไม่มีลิงก์ Premium
    await expect(page.locator('.chatrow[data-kind="dm"]').first()).toBeVisible();
    await expect(page.locator('.chatrow[data-kind="group"]').first()).toBeVisible();
    await expect(page.locator('.chatrow[data-kind="channel"]').first()).toBeHidden();
    await expect(page.locator("input.search")).toBeVisible();
    await expect(page.locator("a.fab")).toBeVisible();
    await expect(page.locator(".tab-servers")).toBeHidden();
    await expect(page.locator(".tab-games")).toBeHidden();
    expect(await page.locator('a[href*="premium" i]').count()).toBe(0);
    expect(await page.evaluate(() => { const s = getComputedStyle(document.querySelector("a.fab")!); return `${s.backgroundColor} ${s.backgroundImage}`; })).toMatch(/239, 102, 23/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (locale === "th") await page.screenshot({ path: "docs/review/wa-mode/home-384.png" });
    // ไปหน้าอื่น / รีโหลด = ยังอยู่ในโหมด (จำในแท็บนี้)
    await page.goto(`/c/${encodeURIComponent(data().dm)}`);
    await page.waitForSelector(".composer textarea");
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    if (locale === "th") await page.screenshot({ path: "docs/review/wa-mode/chat-384.png" });
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    await ctx.close();
  });
}

test("ไม่มี ?app=superapp = เว็บเดิม (Discord): ห้องเซิร์ฟเวอร์อยู่ในรายการ · แท็บครบ · สีเดิม", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json`, colorScheme: "light" });
  const page = await ctx.newPage();
  await page.goto("/home");
  await expect(page.locator("html")).not.toHaveClass(/wa-mode/);
  await expect(page.locator('.chatrow[data-kind="channel"]').first()).toBeVisible();
  await expect(page.locator(".tab-servers")).toBeVisible();
  await expect(page.locator(".tab-games")).toBeVisible();
  expect(await page.evaluate(bg)).toBe("rgb(246, 247, 251)");
  // แท็บใหม่ (ไม่มี sessionStorage) ไม่ติดโหมดจากแท็บอื่น
  const p2 = await ctx.newPage();
  await p2.goto("/home?app=superapp");
  await expect(p2.locator("html")).toHaveClass(/wa-mode/);
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/wa-mode/);
  // ?app=web = ออกจากโหมด
  await p2.goto("/home?app=web");
  await expect(p2.locator("html")).not.toHaveClass(/wa-mode/);
  await ctx.close();
});
