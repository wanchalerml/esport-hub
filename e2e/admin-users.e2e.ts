/**
 * #admin-user-list — แอดมิน (nok) เห็นรายการบัญชี ใหม่สุดก่อน + หัวการ์ด 4 ใบ + ค้นหา · ไม่ใช่แอดมิน (ton) = 404
 * 6 ภาษา ที่ 360 ไม่มีแถบเลื่อนแนวนอน · ภาพ 360/1280
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/admin-users";
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;

async function open(browser: Browser, who: string, width: number, lang = "th") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 860 }, storageState: `${STATE}/${who}.json` });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return { ctx, page: await ctx.newPage() };
}

test("แอดมินเห็นรายการบัญชี ใหม่สุดก่อน · ค้นหา · ภาพ 360/1280", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ภาพ/เลย์เอาต์ — Chromium");
  mkdirSync(SHOTS, { recursive: true });
  for (const w of [360, 1280]) {
    const { ctx, page } = await open(browser, "nok", w);
    const res = await page.goto(`${BASE}/chat/admin`);
    expect(res?.status()).toBe(200);
    await page.getByRole("link", { name: "รายการบัญชีผู้ใช้" }).click();
    await page.waitForURL("**/chat/admin/users**");
    await expect(page.locator(".admin-user-stat")).toHaveCount(4);
    const rows = page.locator(".admin-user");
    expect(await rows.count()).toBeGreaterThan(3);
    // ใหม่สุดก่อน: เวลาเข้าใช้ครั้งแรก (YYYY-MM-DD HH:mm) เรียงลดลง
    const firsts = await rows.locator(".admin-user-meta div:first-child dd").allInnerTexts();
    expect([...firsts].sort().reverse()).toEqual(firsts);
    // อีเมลปิดบางส่วน · ไม่มีวันเกิด
    const text = await page.locator(".admin-user-list").innerText();
    expect(text).toMatch(/\*\*\*@/);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}(?! \d)/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    for (const el of await page.locator(".admin-user-filter input, .admin-user-filter .btn").all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // #admin-user-list-plus: กราฟ 30 แท่ง · ชี้แท่งวันนี้ = ตัวเลขวันนั้น · ป้ายช่องทาง 6 อัน กด ≥ 44px
    const bars = page.locator(".admin-chart-svg g[data-day]");
    await expect(bars).toHaveCount(30);
    const last = bars.last();
    const total = await last.getAttribute("data-total");
    expect(Number(total)).toBeGreaterThan(0);
    await bars.first().hover();
    await last.hover();
    await expect(page.locator(".admin-chart-head .help")).toContainText(String(total));
    await expect(page.locator(".admin-src")).toHaveCount(6);
    for (const el of await page.locator(".admin-src").all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator(".admin-user-src").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/users-${w}.png`, fullPage: w === 360 ? false : true });
    // กรองช่องทางจากป้าย (บัญชี e2e สมัครผ่านลิงก์อีเมล)
    await page.locator(".admin-src", { hasText: "อีเมล" }).click();
    await page.waitForURL(/src=email/);
    expect(await rows.count()).toBeGreaterThan(0);
    for (const t of await page.locator(".admin-user-src dd").allInnerTexts()) expect(t).toContain("อีเมล");
    await page.goto(`${BASE}/chat/admin/users`);
    // ค้นหา @username
    await page.locator('.admin-user-filter input[name="q"]').fill("@e2e_nok");
    await page.locator('.admin-user-filter button[type="submit"]').click();
    await page.waitForURL(/q=/);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("@e2e_nok");
    await ctx.close();
  }
});

test("ไม่ใช่แอดมิน = 404", async ({ browser }) => {
  const { ctx, page } = await open(browser, "ton", 360);
  const res = await page.goto(`${BASE}/chat/admin/users`);
  expect(res?.status()).toBe(404);
  await ctx.close();
});

test("6 ภาษา ที่ 360 ไม่ล้นจอ + ข้อความแปล", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "เลย์เอาต์ — Chromium");
  const titles = new Set<string>();
  for (const lang of LOCALES) {
    const { ctx, page } = await open(browser, "nok", 360, lang);
    await page.goto(`${BASE}/chat/admin/users`);
    await expect(page.locator(".admin-user-stat")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    titles.add(await page.locator(".admin-user-stat").first().innerText());
    await ctx.close();
  }
  expect(titles.size).toBeGreaterThanOrEqual(5);
});
