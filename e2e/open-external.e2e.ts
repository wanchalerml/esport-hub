/**
 * #esport-google-button + #esport-open-external (Kelvin 3 ธ.ค. 2569 · merge-ok20)
 * - ปุ่ม Google ตามแนวทางแบรนด์ (โลโก้ G 4 สี · สูง ≥ 48 · อันดับแรก) light/dark × 5 ภาษา 384px
 * - เปิดจาก Messenger/Facebook/LINE (Android + iPhone) → พาออกไปเบราว์เซอร์หลักครั้งเดียว (URL เดิมครบ) · ไม่วน
 * - เบราว์เซอร์ปกติ / บอตพรีวิวลิงก์ = ไม่ถูกพาออก · iPhone ออกไม่ได้ = แถบวิธีเปิดใน Safari + คัดลอกลิงก์
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { UA } from "./fixtures/ua";

const BASE = "https://localhost:8790";
const SHOTS = "docs/review/google-button";

async function open(b: Browser, path: string, opts: { ua?: string; locale?: string; dark?: boolean } = {}) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, userAgent: opts.ua, colorScheme: opts.dark ? "dark" : "light" });
  await ctx.addCookies([{ name: "lang", value: opts.locale ?? "th", url: BASE }]);
  // จดการพาออกแทนการเปลี่ยนหน้าจริง (intent:// / x-safari-https:// เปิดในเครื่องทดสอบไม่ได้)
  await ctx.addInitScript(() => {
    const w = window as unknown as { __arenaExtNav: (u: string, r?: boolean) => void; __navTo: { url: string; replace: boolean }[] };
    w.__navTo = [];
    w.__arenaExtNav = (url, replace) => void w.__navTo.push({ url, replace: !!replace });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const navs = (p: Page) => p.evaluate(() => (window as unknown as { __navTo: { url: string; replace: boolean }[] }).__navTo);

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  for (const dark of [false, true]) {
    test(`ปุ่ม Google 384px ${locale} ${dark ? "dark" : "light"}`, async ({ browser, browserName }) => {
      const { ctx, page } = await open(browser, "/login", { locale, dark });
      const g = page.locator('[data-testid="google-btn"]');
      await expect(g).toBeVisible();
      const box = (await g.boundingBox())!;
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(48); // Firefox ปัดทศนิยม (47.99998)
      // อันดับแรก: อยู่เหนือช่องอีเมล
      expect(box.y).toBeLessThan((await page.locator("input[type=email]").boundingBox())!.y);
      await expect(g.locator("svg path[fill='#4285F4']")).toHaveCount(1);
      // สีตามธีมของเครื่อง: ตรวจเมื่อเบราว์เซอร์รายงานธีมตรงกับที่จำลอง (Firefox headless บางครั้งไม่รับ colorScheme ที่จำลอง)
      const darkActive = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
      if (darkActive === dark) {
        await expect.poll(() => g.evaluate((el) => getComputedStyle(el).backgroundColor), { timeout: 5000 }).toBe(dark ? "rgb(19, 19, 20)" : "rgb(255, 255, 255)");
      } else expect(browserName).toBe("firefox");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(page.locator('[data-testid="inapp-banner"], [data-testid="inapp-float"]')).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/login-${locale}-${dark ? "dark" : "light"}-384.png` });
      await ctx.close();
    });
  }
}

test("Messenger Android → พาออกไป Chrome (intent) ครั้งเดียว URL เดิมครบ · เปิดซ้ำไม่วน · แถบ+ปุ่มเปิดใน Chrome", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/f/abc123?x=1", { ua: UA.messengerAndroid });
  const n = await navs(page);
  expect(n).toHaveLength(1);
  expect(n[0].url).toBe(`intent://localhost:8790/chat/f/abc123?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(`${BASE}/chat/f/abc123?x=1`)};end`);
  await page.reload();
  expect(await navs(page)).toHaveLength(0); // ครั้งเดียวต่อการเปิด
  await expect(page.locator('[data-testid="inapp-banner"]')).toBeVisible();
  await expect(page.locator('[data-testid="inapp-open"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/messenger-android-384.png` });
  await ctx.close();
});

test("Messenger iPhone → x-safari-https:// แล้วถ้ายังอยู่ ~1.5 วิ = แถบวิธีเปิดใน Safari + คัดลอกลิงก์ · ใช้ต่อในแอปได้ (ปุ่มค้าง)", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/login", { ua: UA.messengerIOS });
  expect((await navs(page))[0].url).toBe(`x-safari-${BASE}/chat/login`);
  await expect(page.locator('[data-testid="inapp-banner"]')).toBeVisible({ timeout: 4000 });
  await expect(page.locator('[data-testid="inapp-banner"]')).toContainText("Safari");
  await expect(page.locator('[data-testid="google-inapp-note"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/messenger-ios-384.png` });
  await page.locator('[data-testid="inapp-banner"] .btn-sm').click();
  await expect(page.locator('[data-testid="inapp-float"]')).toBeVisible();
  await expect(page.locator("input[type=email]")).toBeVisible(); // ลิงก์อีเมลยังใช้ได้
  await ctx.close();
});

test("LINE → เติม openExternalBrowser=1 (LINE เปิดเบราว์เซอร์ภายนอกเอง)", async ({ browser }) => {
  for (const ua of [UA.lineAndroid, UA.lineIOS]) {
    const { ctx, page } = await open(browser, "/help?a=1", { ua });
    const n = await navs(page);
    expect(n[0]).toEqual({ url: `${BASE}/chat/help?a=1&openExternalBrowser=1`, replace: true });
    await ctx.close();
  }
});

test("Facebook Android/iPhone + Instagram → พาออก", async ({ browser }) => {
  for (const [ua, prefix] of [[UA.facebookAndroid, "intent://"], [UA.facebookIOS, "x-safari-"], [UA.instagramIOS, "x-safari-"]] as const) {
    const { ctx, page } = await open(browser, "/", { ua });
    expect((await navs(page))[0]?.url.startsWith(prefix)).toBe(true);
    await ctx.close();
  }
});

test("เบราว์เซอร์ปกติ + บอตพรีวิวลิงก์ = ไม่ถูกพาออก ไม่มีแถบ", async ({ browser }) => {
  for (const ua of [UA.chromeAndroid, UA.safariIOS, UA.fbBot, UA.lineBot, UA.discordBot]) {
    const { ctx, page } = await open(browser, "/login", { ua });
    expect(await navs(page)).toHaveLength(0);
    await page.waitForTimeout(1700);
    await expect(page.locator('[data-testid="inapp-banner"], [data-testid="inapp-float"]')).toHaveCount(0);
    await ctx.close();
  }
});
