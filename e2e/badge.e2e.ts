/** #esport-app-badge: 2 บัญชี · ส่ง 3 ข้อความ → ไอคอน/แท็บ/ชื่อหน้า = 3 → เปิดอ่าน → 0 (ตรวจการเรียก setAppBadge/clearAppBadge) · ตั้งค่าปิดเลข */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;

async function open(b: Browser, who: "nok" | "ton", path: string, locale = "th") {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json` });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __badge: (number | "clear")[] };
    w.__badge = [];
    Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: async (n?: number) => void w.__badge.push(n ?? 0) });
    Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: async () => void w.__badge.push("clear") });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const lastBadge = (p: Page) => p.evaluate(() => (window as unknown as { __badge: (number | "clear")[] }).__badge.at(-1));
async function inRoom(p: Page) {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
}

test("ส่ง 3 ข้อความ → เลข 3 (ไอคอน · แท็บแชท · ชื่อหน้า · แถวแชท) → เปิดอ่าน → 0", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  // เริ่มจากอ่านให้หมดก่อน
  const reader = await open(browser, "ton", dm());
  await inRoom(reader.page);
  await reader.page.waitForTimeout(800);
  await reader.page.goto(`${BASE}/home`);
  await reader.page.waitForTimeout(1200);
  const sender = await open(browser, "nok", dm());
  await inRoom(sender.page);
  for (const n of [1, 2, 3]) {
    await sender.page.fill(".composer textarea", `badge ${n} ${Date.now()}`);
    await sender.page.locator(".composer form button[type=submit]").click();
    await expect(sender.page.locator(".msg.mine.pending")).toHaveCount(0);
  }
  await expect.poll(() => lastBadge(reader.page), { timeout: 5000 }).toBe(3);
  await expect(reader.page.locator("nav.tabbar .tab-count")).toHaveText("3");
  await expect(reader.page).toHaveTitle(/^\(3\) /);
  await expect(reader.page.locator(".chatrow .unread-count").first()).toHaveText("3");
  await reader.page.screenshot({ path: "docs/review/badge-384.png" });
  // เปิดอ่าน → 0
  await reader.page.locator(".chatrow", { has: reader.page.locator(".unread-count") }).first().click();
  await inRoom(reader.page);
  await expect.poll(() => lastBadge(reader.page), { timeout: 5000 }).toBe("clear");
  await expect(reader.page).not.toHaveTitle(/^\(\d+\)/);
  await expect(reader.page.locator("nav.tabbar .tab-count")).toHaveCount(0);
  await sender.ctx.close();
  await reader.ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`ตั้งค่าเลขบนไอคอน 384px ${locale}`, async ({ browser }) => {
    const s = await open(browser, "ton", "/settings/notifications", locale);
    await expect(s.page.locator("[data-guide=badge] input")).toBeChecked();
    expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await s.ctx.close();
  });
}
