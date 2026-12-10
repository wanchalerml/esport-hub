/** #icon-refresh-hint-chat: แอปที่ติดตั้งไว้ก่อนไอคอน v3 (standalone จำลอง) → แถบครั้งเดียว + วิธีทำ Android/iPhone + X · เบราว์เซอร์/Super Apps ไม่ขึ้น */
import { expect, test, type Browser } from "@playwright/test";

const BASE = "https://localhost:8790";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

async function open(browser: Browser, o: { standalone: boolean; ua?: string; width?: number; seen?: string; lang?: string; path?: string }) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 360, height: 800 }, ...(o.ua ? { userAgent: o.ua } : {}) });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  await ctx.addInitScript(([standalone, seen]) => {
    if (standalone) {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => (q.includes("display-mode: standalone") ? ({ ...mm(q), matches: true, media: q } as MediaQueryList) : mm(q));
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    }
    if (seen && !sessionStorage.getItem("seeded")) {
      localStorage.setItem("arena-icon-version", seen);
      sessionStorage.setItem("seeded", "1");
    }
  }, [o.standalone, o.seen ?? ""] as const);
  const page = await ctx.newPage();
  await page.goto(o.path ?? "/login");
  return { ctx, page };
}

test.describe.configure({ mode: "serial" });

for (const width of [280, 360, 1280]) {
  test(`แอปติดตั้งไว้ก่อน (Android) ${width}: แถบขึ้นครั้งเดียว · X ปิด · เปิดใหม่ไม่ขึ้นอีก`, async ({ browser }) => {
    const { ctx, page } = await open(browser, { standalone: true, ua: ANDROID, width, seen: "71b536b5" });
    const hint = page.getByTestId("icon-hint");
    await expect(hint).toBeVisible();
    await expect(hint).toHaveAttribute("data-os", "android");
    await expect(hint).toContainText("มีไอคอนใหม่");
    await expect(hint).toContainText("Chrome");
    const box = (await hint.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    const x = page.getByTestId("icon-hint-close");
    const xb = (await x.boundingBox())!;
    expect(Math.min(xb.width, xb.height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (width === 360) await page.screenshot({ path: "docs/review/arena-logo-v3/icon-hint-android-360.png" });
    await x.click();
    await expect(hint).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(500);
    await expect(hint).toHaveCount(0);
    await ctx.close();
  });
}

test("iPhone (ติดตั้งก่อนมีระบบนี้ = ไม่มีค่าจำ) → วิธี Safari · ภาษาอังกฤษ", async ({ browser }) => {
  const { ctx, page } = await open(browser, { standalone: true, ua: IPHONE, lang: "en" });
  const hint = page.getByTestId("icon-hint");
  await expect(hint).toHaveAttribute("data-os", "ios");
  await expect(hint).toContainText("reinstall");
  await expect(hint).toContainText("Safari");
  await page.screenshot({ path: "docs/review/arena-logo-v3/icon-hint-iphone-360-en.png" });
  // ครั้งเดียว: ไม่กด X ก็ไม่ขึ้นอีก
  await page.reload();
  await page.waitForTimeout(500);
  await expect(hint).toHaveCount(0);
  await ctx.close();
});

test("เปิดในเบราว์เซอร์ปกติ → ไม่ขึ้น (จำเวอร์ชันไว้: ติดตั้งทีหลังก็ไม่ขึ้น)", async ({ browser }) => {
  const { ctx, page } = await open(browser, { standalone: false, ua: ANDROID });
  await page.waitForTimeout(800);
  await expect(page.getByTestId("icon-hint")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("arena-icon-version"))).toMatch(/^[0-9a-f]{8}$/);
  await ctx.close();
});

test("Super Apps (?app=superapp) แม้ standalone → ไม่ขึ้น (shell ทำเอง)", async ({ browser }) => {
  const { ctx, page } = await open(browser, { standalone: true, ua: ANDROID, seen: "71b536b5", path: "/help?app=superapp" });
  await expect(page).toHaveURL(/localhost:8790\/chat\/help/); // ยังอยู่หน้าเรา (ไม่ถูกพาไป shell)
  await page.waitForTimeout(800);
  await expect(page.getByTestId("icon-hint")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("arena-icon-version"))).toBe("71b536b5"); // ไม่แตะค่าของ shell
  await ctx.close();
});
