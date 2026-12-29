/** #legal-label-off (issue #229): /privacy /terms /guidelines 6 ภาษา + หน้าที่ลิงก์ไปหา ไม่มีป้ายร่าง · ยัง noindex · ไม่ล้นที่ 320/360 */
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const BASE = "https://localhost:8790";
const SHOTS = "docs/review/legal-label-off";
mkdirSync(SHOTS, { recursive: true });
const LABEL = /ร่าง|ฉบับจริง|\bdraft\b|pending legal review|草稿|초안|ຮ່າງ|bản nháp/i;

test("หน้ากฎหมาย + ท้ายหน้าแรก/ล็อกอิน: ไม่มีป้ายร่าง · noindex คงเดิม · จอแคบไม่ล้น", async ({ browser }, info) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    for (const path of ["privacy", "terms", "guidelines", "login", ""]) {
      await p.goto(`/chat/${path}`);
      const main = p.locator("main");
      await expect(main).toBeVisible();
      expect(await main.innerText(), `${lang} /${path}`).not.toMatch(LABEL);
      await expect(p.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      if (["privacy", "terms", "guidelines"].includes(path)) await expect(p.locator(".banner").first()).toContainText("2026-12-29-r8");
      for (const width of [320, 360]) {
        await p.setViewportSize({ width, height: 780 });
        expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${lang} /${path} ${width}`).toBeLessThanOrEqual(0);
      }
      if (info.project.name === "chromium" && path === "privacy" && ["th", "en"].includes(lang)) await p.screenshot({ path: `${SHOTS}/privacy-${lang}-360.png` });
    }
  }
  await ctx.close();
});
