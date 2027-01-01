/** #calls-instant (issue #253): สายไม่ดัง → ระบบถามยี่ห้อพร้อมปุ่ม → กดแล้วได้คู่มือ · ไม่เรียก AI · 6 ภาษา 320/390/1280 */
import { expect, test } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/calls-instant";
test.describe.configure({ mode: "serial" }); // ห้องผู้ช่วยเดียวกัน
const Q = { th: "โทรมาไม่ดัง", lo: "ໂທມາບໍ່ດັງ", en: "incoming calls don't ring", "zh-Hans": "来电不响", ko: "전화가 와도 안 울려요", vi: "cuộc gọi đến không đổ chuông" };

for (const [lang, q] of Object.entries(Q))
  test(`ถามยี่ห้อ → กดปุ่ม → คู่มือ ${lang}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "state ร่วม — Chromium");
    const dark = lang === "lo" || lang === "ko";
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 830 }, storageState: `${STATE}/hb.json` });
    if (dark) await darkTheme(ctx);
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    const p = await ctx.newPage();
    await p.goto(`${BASE}/support`);
    const ack = p.locator(`[data-testid="support-notice"] .btn-primary`);
    await expect(ack.or(p.locator(".composer textarea"))).toBeVisible();
    if (await ack.isVisible()) await ack.click();
    // ห้องเดิมจากภาษาก่อนหน้า: คุยเรื่องอื่น 3 รอบก่อน (ระบบจำยี่ห้อที่เพิ่งบอกไว้ 3 รอบ)
    const all = p.locator('.support-msg[data-role="ai"]:not(.streaming)');
    if (lang !== "th")
      for (let i = 0; i < 3; i++) {
        const m = await all.count();
        await p.fill(".composer textarea", "hello");
        await p.locator('.composer button[type="submit"]').click();
        await expect(all).toHaveCount(m + 1);
      }
    const ai = p.locator('.support-msg[data-source="guide"]');
    const n = await ai.count();
    await p.fill(".composer textarea", q);
    await p.locator('.composer button[type="submit"]').click();
    await expect(ai).toHaveCount(n + 1);
    const box = p.locator('[data-testid="support-choices"]');
    await expect(box.locator("button")).toHaveCount(7);
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 830 });
      const r = await box.evaluate((e) => ({ over: document.documentElement.scrollWidth - innerWidth, h: Math.min(...[...e.children].map((x) => x.getBoundingClientRect().height)), right: Math.max(...[...e.children].map((x) => x.getBoundingClientRect().right)) - innerWidth }));
      expect(r.over, `${width}`).toBeLessThanOrEqual(1);
      expect(r.right, `${width}`).toBeLessThanOrEqual(0);
      expect(r.h, `${width}`).toBeGreaterThanOrEqual(44);
      if (width !== 320) await p.screenshot({ path: `${SHOTS}/ask-${lang}-${width}.png` });
    }
    await p.setViewportSize({ width: 390, height: 830 });
    await box.locator("button", { hasText: "OPPO" }).click();
    await expect(ai).toHaveCount(n + 2);
    await expect(ai.last()).toContainText("/help/calls/oppo?lang=");
    await expect(box).toHaveCount(0); // ปุ่มหายเมื่อเลือกแล้ว
    await p.screenshot({ path: `${SHOTS}/steps-${lang}.png` });
    await ctx.close();
  });
