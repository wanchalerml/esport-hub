/** #ui-refresh-chat (issue #241) ขั้น 2.1 — เพิ่มเพื่อน · แชทใหม่ · สร้างกลุ่ม · ติดดาว · แชร์เข้าแชท · ลิงก์เชิญ
 * ไม่ล้น 320–1280 × ตัวหนังสือ 100/200% × 6 ภาษา · ไล่สีไม่เกิน 1 ปุ่มต่อหน้า · ช่องเลือก/ปุ่ม ≥ 44px */
import { expect, test, type Browser, type Page } from "@playwright/test";

const BASE = "https://localhost:8790";
const WIDTHS = [320, 360, 390, 768, 1280];
const SHARE = `/share?url=${encodeURIComponent("https://app.aaiixz.com/")}&text=hi`;
/** หน้า → สิ่งที่รอ → จำนวนปุ่มไล่สี */
const PAGES: [string, string, number][] = [
  ["/friends/add", ".qr svg", 1], ["/new", ".chatrow[href$=\"/new/group\"]", 0], ["/new/group", ".pick-row", 1], ["/starred", "main", 0], [SHARE, ".share-row", 1], ["/invite/nope1234", ".ic-tile", 0],
];
const open = async (browser: Browser, lang: string) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: ".e2e/state/nok.json" });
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
  test(`${lang}: 6 หน้าไม่ล้น 320–1280 · ตัวหนังสือ 100/200%`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th" && lang !== "vi", "WebKit/Firefox ตรวจไทยกับเวียดนาม (คำยาวสุด)");
    const { ctx, page } = await open(browser, lang);
    const bad: string[] = [];
    for (const [path, ready] of PAGES) {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(`${BASE}/chat${path}`);
      await page.locator(ready).first().waitFor();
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

test("ปุ่มไล่สีไม่เกิน 1 ปุ่มต่อหน้า · ปุ่มหลักและแถวเลือก ≥ 44px", async ({ browser }) => {
  const { ctx, page } = await open(browser, "th");
  for (const [path, ready, n] of PAGES) {
    await page.goto(`${BASE}/chat${path}`);
    await page.locator(ready).first().waitFor();
    await expect.poll(() => heroes(page), { message: path }).toBe(n);
    for (const el of await page.locator("main :is(.btn, .pick-row, .share-row, .chatrow)").locator("visible=true").all())
      expect(Math.round((await el.boundingBox())!.height * 100) / 100, path).toBeGreaterThanOrEqual(44); // Firefox คืน 43.99994 สำหรับ 44 พอดี
  }
  await ctx.close();
});

test("สร้างกลุ่ม: แตะทั้งแถวเพื่อเลือก · แถวที่เลือกมีพื้นสี", async ({ browser }) => {
  const { ctx, page } = await open(browser, "th");
  await page.goto(`${BASE}/chat/new/group`);
  const row = page.locator(".pick-row").first();
  await expect(async () => {
    await row.click({ position: { x: 60, y: 20 } });
    await expect(row.locator("input")).toBeChecked({ timeout: 500 });
  }).toPass();
  expect(await row.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  await ctx.close();
});
