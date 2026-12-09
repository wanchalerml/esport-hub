/** #arena-call-push: แถบชวนเปิดแจ้งเตือนบน /home (ไม่ขอสิทธิ์เอง · iPhone = ขั้นตอนติดตั้ง) · ตั้งค่าแยกสาย/ข้อความ · เสียงสั้นเมื่อข้อความเข้าห้องอื่น */
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { pushDm: string };
// เซิร์ฟเวอร์ทดสอบไม่มีคีย์ VAPID → จำลองว่าเปิดใช้แล้ว (คีย์สาธารณะปลอม ไม่ใช่ความลับ)
const FAKE = { enabled: true, publicKey: "B".repeat(87), devices: 0, hide_content: false, calls: true, msgs: true };
const routePush = (ctx: BrowserContext) => ctx.route("**/api/push", (r) => (r.request().method() === "GET" ? r.fulfill({ json: FAKE }) : r.continue()));

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`แถบเปิดแจ้งเตือน /home 384px ${locale}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "Notification/PushManager ต่างกันตามเบราว์เซอร์ — ทดสอบ UI ที่ Chromium");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    await routePush(ctx);
    const page = await ctx.newPage();
    let asked = 0;
    await page.exposeFunction("__asked", () => asked++);
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "default" });
      Notification.requestPermission = () => ((window as unknown as { __asked: () => void }).__asked(), Promise.resolve("default" as NotificationPermission));
    });
    await page.goto("/home");
    const bar = page.getByTestId("push-prompt");
    await expect(bar).toBeVisible();
    expect(asked).toBe(0); // ไม่ขอสิทธิ์จนกว่าจะกดปุ่ม
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await bar.locator("button.primary").click();
    await expect.poll(() => asked).toBe(1);
    await expect(bar).toBeVisible(); // ปิดกล่องขอสิทธิ์ (ยังไม่ตัดสินใจ) = แถบยังอยู่
    await bar.locator("button").last().click(); // ไว้ทีหลัง
    await expect(bar).toBeHidden();
    await page.reload();
    await page.waitForSelector(".chat-list, main");
    await page.waitForTimeout(500);
    await expect(bar).toBeHidden(); // จำไว้ 14 วัน
    await ctx.close();
  });
}

test("iPhone ยังไม่ติดตั้ง: แถบบอกขั้นตอนเพิ่มลงหน้าจอโฮม ไม่มีปุ่มขอสิทธิ์", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "จำลอง UA iPhone บน Chromium");
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    hasTouch: true,
    storageState: `${STATE}/nok.json`,
  });
  await routePush(ctx);
  const page = await ctx.newPage();
  await page.goto("/home");
  const bar = page.getByTestId("push-prompt");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("หน้าจอโฮม");
  await expect(bar.locator("button.primary")).toHaveCount(0);
  await ctx.close();
});

test("ตั้งค่า: เปิด/ปิดแจ้งเตือนสายกับข้อความแยกกัน · เสียงข้อความในแอป", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วมกันข้ามเบราว์เซอร์");
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/pa.json` });
  const page = await ctx.newPage();
  await page.goto("/settings/notifications");
  const calls = page.getByTestId("push-calls");
  await expect(calls).toBeVisible();
  const was = await calls.isChecked(); // retry ไม่พึ่งค่าเดิม
  const flip = () => Promise.all([page.waitForResponse((r) => r.url().endsWith("/chat/api/push/prefs")), page.getByTestId("push-calls").click()]);
  await flip();
  await page.reload();
  await expect(page.getByTestId("push-calls")).toBeChecked({ checked: !was });
  await expect(page.getByTestId("push-msgs")).toBeChecked();
  await flip();
  await expect(page.getByTestId("push-calls")).toBeChecked({ checked: was });
  await page.getByTestId("push-blip").uncheck();
  expect(await page.evaluate(() => localStorage.getItem("msg-sound"))).toBe("0");
  await page.getByTestId("push-blip").check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await ctx.close();
});

test("เปิดแอปอยู่หน้าอื่น → ข้อความ DM เข้า = เสียงสั้น · อยู่ในห้องนั้นเอง = ไม่ดัง", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ใช้คู่ผู้ใช้เดียวกัน");
  const room = `/c/${encodeURIComponent(data().pushDm)}`;
  const ca = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/pa.json` });
  const cb = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/pb.json` });
  const a = await ca.newPage();
  const b = await cb.newPage();
  await b.goto("/home");
  await b.waitForFunction(() => document.readyState === "complete");
  await b.waitForTimeout(1500); // hub ต่อแล้ว
  await a.goto(room);
  await a.waitForSelector(".composer textarea");
  const send = async (t: string) => {
    await a.fill(".composer textarea", t);
    await a.locator(".composer form button[type=submit]").click();
  };
  await send("ding?");
  await expect.poll(() => b.evaluate(() => (globalThis as { __blips?: number }).__blips ?? 0), { timeout: 10_000 }).toBe(1);
  // เปิดห้องนั้นอยู่ = ไม่ดัง
  await b.goto(room);
  await b.waitForSelector(".composer textarea");
  await b.waitForTimeout(1500);
  await send("in room");
  await expect(b.locator(".bubble", { hasText: "in room" })).toBeVisible();
  await b.waitForTimeout(800);
  expect(await b.evaluate(() => (globalThis as { __blips?: number }).__blips ?? 0)).toBe(0);
  await ca.close();
  await cb.close();
});

test("#notify-contract-v2 ข้อ 7: arena.aaiixz.com เปิดแจ้งเตือนอยู่ + บัญชีมีเครื่องในแอป → แถบย้ายไปที่แอป (ยกเลิกเมื่อกดเท่านั้น)", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "จำลอง PushManager บน Chromium");
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
  let deleted = 0;
  await ctx.route("**/api/push", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { ...FAKE, devices: 2, app_devices: 1 } }) : r.continue()));
  await ctx.route("**/api/push/subscriptions", (r) => {
    if (r.request().method() !== "DELETE") return r.continue();
    deleted++;
    expect(JSON.parse(r.request().postData() ?? "{}").endpoint).toBe("https://fcm.googleapis.com/fcm/send/arena-device");
    return r.fulfill({ json: { ...FAKE, devices: 1, app_devices: 1 } });
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __unsub: number };
    w.__unsub = 0;
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/arena-device", unsubscribe: async () => (w.__unsub++, true), toJSON: () => ({}) };
    const reg = { pushManager: { getSubscription: async () => sub } };
    Object.defineProperty(navigator, "serviceWorker", {
      value: { ready: Promise.resolve(reg), register: async () => reg, addEventListener() {}, removeEventListener() {}, controller: null },
    });
  });
  await page.goto("/home");
  const bar = page.getByTestId("push-move");
  await expect(bar).toBeVisible();
  await expect(page.getByTestId("push-prompt")).toHaveCount(0);
  expect(deleted).toBe(0); // ไม่ลบเอง
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: "docs/review/notify-contract-v2/push-move-384.png" });
  await page.getByTestId("push-move-btn").click();
  await expect(bar).toBeHidden();
  expect(deleted).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __unsub: number }).__unsub)).toBe(1);
  await ctx.close();
});
