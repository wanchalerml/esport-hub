/**
 * #stt-correct-alert (superapp-101) — แอดมินเห็นแจ้งเตือนอัตราแก้ > 30% ที่หน้า /admin/stt-rate · กดประเมินโมเดลฟรี
 * ไม่สลับโมเดลเอง · Azure แสดงเป็นตัวเลือกเท่านั้น · ภาพ 360/1280 → docs/review/stt-correct-alert
 */
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/stt-correct-alert";
test.describe.configure({ mode: "serial" });

test.beforeAll(({ browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม D1 — Chromium");
  // แถวแจ้งเตือนสัปดาห์ก่อน (cron สร้างจริงจาก stt_weekly · ทดสอบ cron ใน vitest แล้ว)
  const d = new Date(Date.now() + 7 * 3_600_000 - 7 * 86_400_000);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const week = d.toISOString().slice(0, 10);
  execFileSync("npx", ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--command", `INSERT OR IGNORE INTO stt_alerts (week, lang, rate, sample, created_at) VALUES ('${week}', 'lo', 42.5, 64, 0)`], { stdio: "ignore" });
});

test("แอดมินเห็นแจ้งเตือน + ประเมินโมเดลฟรี · ไม่ใช่แอดมิน = ไม่เห็น", async ({ browser }) => {
  for (const width of [360, 1280]) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 800 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/admin/stt-rate`);
    const al = page.getByTestId("stt-alert").filter({ has: page.locator("strong", { hasText: "42.5%" }) });
    await expect(al).toBeVisible();
    await expect(page.getByTestId("stt-alert-azure")).toBeVisible();
    await al.getByTestId("stt-alert-eval-btn").click();
    await expect(al.getByTestId("stt-alert-eval").or(al.locator("p.help"))).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByTestId("stt-alerts").screenshot({ path: `${SHOTS}/alert-${width}.png` });
    await ctx.close();
  }
  const s = await browser.newContext({ ignoreHTTPSErrors: true, storageState: `${STATE}/qc.json` });
  const r = await s.request.post(`${BASE}/chat/api/admin/stt-alerts/eval`, { data: {}, headers: { Origin: BASE } });
  expect(r.status()).toBeGreaterThanOrEqual(400);
  await s.close();
});
