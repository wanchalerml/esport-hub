/**
 * #call-push-fcm: ปุ่ม "ทดสอบสายเข้า (10 วิ)" บนหน้าแจ้งเตือนของแชท · 6 ภาษา · 384 + 1280
 * เซิร์ฟเวอร์ทดสอบไม่มี VAPID/FCM → จำลองคำตอบของ /chat/api/push/test-call (ตรรกะฝั่งเซิร์ฟเวอร์อยู่ใน test/call-push.test.ts)
 * กดรับจากแจ้งเตือน = เปิด ?testcall=<id> → หน้าแสดงผล (ไม่เปิดสายจริง)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const SHOTS = "docs/review/test-call";
mkdirSync(SHOTS, { recursive: true });

const status = (over: Record<string, unknown>) => ({ id: "test-x", state: "waiting", ring_at: Date.now() + 10_000, end_at: Date.now() + 55_000, devices: 0, sent: 0, web: 0, fcm: 0, ended: null, answered_at: null, remaining: 2, ...over });
async function inView(page: Page, sel: string) {
  const ok = await page.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth + 0.5 && r.height >= 40;
  });
  expect(ok, `${sel} อยู่ในจอ สูง ≥ 40`).toBe(true);
}

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`ทดสอบสายเข้า 384 ${locale}: กด → นับถอยหลัง 10 วิ → ส่งถึงกี่เครื่อง`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && locale !== "th", "ภาษาอื่นตรวจบน Chromium พอ");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    let polls = 0;
    let posted = 0;
    await page.route("**/chat/api/push/test-call**", async (r) => {
      if (r.request().method() === "POST") {
        posted++;
        return r.fulfill({ json: { ...status({}), registered: 2 } });
      }
      polls++;
      return r.fulfill({ json: polls < 2 ? status({}) : status({ state: "ringing", devices: 2, sent: 2, web: 1, fcm: 1 }) });
    });
    await page.goto("/settings/notifications");
    const btn = page.getByTestId("test-call-btn");
    await expect(btn).toBeVisible();
    await btn.scrollIntoViewIfNeeded();
    await inView(page, "[data-testid=test-call-btn]");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await btn.click();
    await expect(page.getByTestId("test-call-status")).toContainText(/\d/);
    await expect(btn).toBeDisabled(); // กดซ้ำระหว่างรอ/ดังไม่ได้
    await expect(page.getByTestId("test-call-status")).toContainText("2", { timeout: 10_000 });
    expect(posted).toBe(1);
    if (browserName === "chromium") await page.getByTestId("test-call").screenshot({ path: `${SHOTS}/ringing-384-${locale}.png` });
    await ctx.close();
  });
}

test("ทดสอบสายเข้า: จำกัด 3 ครั้ง/10 นาที · ไม่มีเครื่อง = บอกเหตุผล", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }]);
  const page = await ctx.newPage();
  let err = "rate_limited";
  await page.route("**/chat/api/push/test-call", (r) => r.fulfill({ status: err === "rate_limited" ? 429 : 422, json: { error: err } }));
  await page.goto("/settings/notifications");
  await expect(page.getByTestId("test-call")).toHaveAttribute("data-ready", "1"); // รอ hydrate ก่อนคลิก (firefox เคยคลิกปุ่ม SSR ที่ยังไม่มี handler)
  await page.getByTestId("test-call-btn").click();
  await expect(page.getByTestId("test-call-error")).toContainText("3");
  err = "no_devices";
  await page.getByTestId("test-call-btn").click();
  await expect(page.getByTestId("test-call-error")).toContainText("เปิดแจ้งเตือน");
  await ctx.close();
});

test("กดรับสายทดสอบ (?testcall=<id>) → หน้าผล · บันทึกว่ารับ", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }]);
  const page = await ctx.newPage();
  let answered: unknown = null;
  await page.route("**/chat/api/push/test-call/answer", async (r) => {
    answered = r.request().postDataJSON();
    return r.fulfill({ json: status({ state: "ended", ended: "answered", devices: 2, sent: 2, answered_at: Date.now() }) });
  });
  await page.goto("/settings/notifications?testcall=test-x");
  await expect(page.getByTestId("test-call-status")).toContainText("รับสายทดสอบได้");
  await expect(page.getByTestId("test-call-status")).toContainText("2 จาก 2");
  expect(answered).toEqual({ id: "test-x" });
  await expect(page.getByTestId("test-call")).toBeInViewport();
  if (browserName === "chromium") await page.getByTestId("test-call").screenshot({ path: `${SHOTS}/answered-384-th.png` });
  await ctx.close();
});

test("แอดมิน: ผลทดสอบสายเข้าตามรุ่นเครื่อง/Android (384 + 1280)", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ข้อมูลตัวอย่างใน D1 ร่วมกันข้ามเบราว์เซอร์");
  const sql = (q: string) => execFileSync("npx", ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--command", q], { stdio: "ignore" });
  const now = Date.now();
  const row = (id: string, model: string, android: string, perms: string, lat: string, rang: string) =>
    `('e2e-tcr-${id}', (SELECT id FROM users ORDER BY created_at LIMIT 1), 'test-e2e-${id}', '${model}', '${android}', '1.4.0', ${perms}, ${now - 60_000}, ${lat === "NULL" ? "NULL" : now - 60_000 + Number(lat)}, ${lat}, ${rang}, 1, ${now}, ${now})`;
  sql(
    `DELETE FROM test_call_results WHERE id LIKE 'e2e-tcr-%'; INSERT INTO test_call_results (id, user_id, call_id, model, android, app_ver, perm_notify, perm_fullscreen, perm_battery, perm_ringtone, ring_at, delivered_at, latency_ms, rang, first_run, created_at, updated_at) VALUES ` +
      [row("1", "Samsung SM-A546E", "14", "1, 0, 0, 1", "1800", "1"), row("2", "Samsung SM-A546E", "14", "1, 1, 0, 1", "4200", "0"), row("3", "Xiaomi 2201117TG", "13", "0, NULL, NULL, NULL", "NULL", "NULL")].join(", "),
  );
  try {
    for (const width of [384, 1280]) {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 830 }, storageState: `${STATE}/nok.json` });
      await ctx.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }]);
      const page = await ctx.newPage();
      await page.goto("/admin");
      await page.getByTestId("admin-test-calls-link").click();
      const box = page.getByTestId("admin-test-calls");
      await expect(box).toContainText("Samsung SM-A546E");
      await expect(box.locator("tr", { hasText: "Samsung SM-A546E" })).toContainText("50% (2)");
      await expect(box.locator("tr", { hasText: "Samsung SM-A546E" })).toContainText("แบตเตอรี่ (2)");
      await expect(box.locator("tr", { hasText: "Samsung SM-A546E" })).toContainText("3.0 s");
      await expect(box.locator("tr", { hasText: "Xiaomi" })).toContainText("แจ้งเตือน (1)");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); // ตารางเลื่อนในกล่อง ไม่ล้นทั้งหน้า
      await box.screenshot({ path: `${SHOTS}/admin-${width}.png` });
      await ctx.close();
    }
  } finally {
    sql("DELETE FROM test_call_results WHERE id LIKE 'e2e-tcr-%'");
  }
});
