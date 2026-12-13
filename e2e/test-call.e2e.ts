/**
 * #call-push-fcm: ปุ่ม "ทดสอบสายเข้า (10 วิ)" บนหน้าแจ้งเตือนของแชท · 6 ภาษา · 384 + 1280
 * เซิร์ฟเวอร์ทดสอบไม่มี VAPID/FCM → จำลองคำตอบของ /chat/api/push/test-call (ตรรกะฝั่งเซิร์ฟเวอร์อยู่ใน test/call-push.test.ts)
 * กดรับจากแจ้งเตือน = เปิด ?testcall=<id> → หน้าแสดงผล (ไม่เปิดสายจริง)
 */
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
