/**
 * #esport-add-friend + #esport-settings-no-arrow (Kelvin 3 ธ.ค. 2569)
 * - /friends: ปุ่ม "+ เพิ่มเพื่อน" บนสุด · เหลือคำขอ + เพื่อนของฉัน (เห็นรายชื่อทันทีไม่ต้องเลื่อน) · ไม่มี QR/สแกน/ค้นหาในหน้านี้
 * - /friends/add: QR · แชร์/คัดลอกลิงก์ · สร้างลิงก์ใหม่ · ปิดลิงก์ · สแกน QR · ค้นหา @ชื่อผู้ใช้ · ปุ่มย้อนกลับ
 * - ทางเข้าเดิมชี้มาหน้าใหม่ · /settings ไม่มีลูกศรท้ายแถว (แถวยังกดได้) · 384px 5 ภาษา + คอม 1280
 */
import { expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/add-friend";

async function open(b: Browser, path: string, opts: { locale?: string; width?: number; who?: string } = {}) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: opts.width ?? 384, height: opts.width && opts.width > 1000 ? 800 : 830 }, storageState: `${STATE}/${opts.who ?? "nok"}.json` });
  await ctx.addCookies([{ name: "lang", value: opts.locale ?? "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`เพื่อน → เพิ่มเพื่อน 384px ${locale}`, async ({ browser }) => {
    const { ctx, page } = await open(browser, "/friends", { locale });
    const btn = page.locator('[data-testid="add-friend-btn"]');
    await expect(btn).toBeVisible();
    // #timeline-open: การ์ดไทม์ไลน์อยู่บนสุด (issue #239) → ปุ่มเพิ่มเพื่อนต่อจากการ์ดทันที
    const card = (await page.getByTestId("timeline-link").boundingBox())!;
    expect(card.y).toBeLessThan(140);
    expect((await btn.boundingBox())!.y - (card.y + card.height)).toBeLessThan(24);
    await expect(page.locator(".qr")).toHaveCount(0);
    await expect(page.locator("input[type=search]")).toHaveCount(0);
    // รายชื่อเพื่อนเห็นทันทีโดยไม่ต้องเลื่อน (nok มีเพื่อน ton/mint)
    const firstFriend = page.locator(".person").first();
    await expect(firstFriend).toBeVisible();
    expect((await firstFriend.boundingBox())!.y).toBeLessThan(700);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/friends-${locale}-384.png` });
    await btn.click();
    await page.waitForURL("**/friends/add");
    await expect(page.locator(".back")).toBeVisible();
    await expect(page.locator("input[type=search]")).toBeVisible();
    await expect(page.locator(".qr")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/add-${locale}-384.png`, fullPage: true });
    await ctx.close();
  });
}

test("หน้าเพิ่มเพื่อน: ค้นหา @ชื่อผู้ใช้ · แชร์/คัดลอก/สร้างใหม่/ปิดลิงก์ · สแกน QR ครบ · ย้อนกลับ", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม (ลิงก์ของ mint) — Chromium");
  const { ctx, page } = await open(browser, "/friends/add", { who: "mint" });
  await page.fill("input[type=search]", "e2e_t");
  await expect(page.locator(".person", { hasText: "@e2e_ton" })).toBeVisible();
  for (const name of ["คัดลอกลิงก์", "สร้างลิงก์ใหม่", "สแกน QR"]) await expect(page.getByRole("button", { name }).first()).toBeVisible();
  const off = page.getByRole("button", { name: /ปิดลิงก์/ });
  await off.click();
  await expect(page.getByRole("button", { name: /เปิดลิงก์/ })).toBeVisible();
  await page.getByRole("button", { name: /เปิดลิงก์/ }).click();
  await expect(page.getByRole("button", { name: /ปิดลิงก์/ })).toBeVisible();
  await page.locator(".back").click();
  await page.waitForURL((u) => u.pathname === "/chat/friends");
  await ctx.close();
});

test("ทางเข้าเดิมชี้มาหน้าเพิ่มเพื่อน (แชทใหม่ ✎)", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/new");
  await expect(page.locator('a[href="/chat/friends/add"]')).toBeVisible();
  await ctx.close();
});

test("ตั้งค่า: ไม่มีลูกศรท้ายแถว · แถวยังกดได้ทั้งแถว", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/settings");
  const rows = page.locator(".settings-nav:not(.rail) .settings-link");
  expect(await rows.count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".settings-link .chev")).toHaveCount(0);
  for (const r of await rows.all()) await expect(r.locator("svg")).toHaveCount(1); // ไอคอนซ้ายอย่างเดียว
  await rows.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/after-settings-384.png` });
  const href = await rows.nth(1).getAttribute("href");
  const box = (await rows.nth(1).boundingBox())!;
  await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2); // กดท้ายแถว (เดิมเป็นลูกศร)
  await page.waitForURL(`**${href}`);
  await ctx.close();
});

test("คอม 1280: เพื่อน + เพิ่มเพื่อน", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/friends", { width: 1280 });
  await expect(page.locator('[data-testid="add-friend-btn"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/friends-1280.png` });
  await page.locator('[data-testid="add-friend-btn"]').click();
  await page.waitForURL("**/friends/add");
  await page.screenshot({ path: `${SHOTS}/add-1280.png` });
  await ctx.close();
});
