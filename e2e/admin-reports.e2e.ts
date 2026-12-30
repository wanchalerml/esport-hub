/**
 * #admin-reports (superapp-78) — ton แจ้งปัญหา (ข้อความ + รูป) → แอดมิน nok เห็นในหน้าเรื่องแจ้งปัญหา (ข้างรายการบัญชี):
 * เวลา · ข้อความ · รูป · ผู้แจ้ง (ชื่อ · เข้าใช้ครั้งแรก · มาจากไหน) · สถานะ ใหม่ → กำลังดู → แก้แล้ว · ไม่ใช่แอดมิน = 404 · 360 ไม่มีเลื่อนแนวนอน
 */
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/admin-reports";

test("แจ้งปัญหา → แอดมินเห็น + เปลี่ยนสถานะ · คนทั่วไป 404", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  mkdirSync(SHOTS, { recursive: true });
  const msg = `admin-reports e2e ${Date.now()}`;
  const c = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ton.json` });
  const p = await c.newPage();
  await p.goto(`${BASE}/chat/settings/report`);
  const form = p.getByTestId("report-problem");
  await expect(form.locator(".report-auto span").nth(2)).toHaveText(/\d/); // โหลด error ล่าสุดแล้ว = hydrate เสร็จ (กรอกก่อนนี้ค่าหาย)
  await form.locator("textarea").fill(msg);
  await form.getByTestId("report-images").setInputFiles([{ name: "a.png", mimeType: "image/png", buffer: await p.screenshot({ type: "png" }) }]);
  await expect(form.locator(".report-thumb")).toHaveCount(1);
  const res = p.waitForResponse((r) => r.url().includes("/api/report-problem") && r.request().method() === "POST");
  await form.locator("button.btn-primary").click();
  expect((await res).status()).toBe(201);
  // ไม่ใช่แอดมิน = 404
  expect((await p.goto(`${BASE}/chat/admin/reports`))?.status()).toBe(404);
  await c.close();

  for (const w of [360, 1280]) {
    const a = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: 900 }, storageState: `${STATE}/nok.json` });
    await a.addCookies([{ name: "lang", value: "th", url: BASE }]);
    const ap = await a.newPage();
    await ap.goto(`${BASE}/chat/admin/users`);
    await ap.getByRole("link", { name: "เรื่องแจ้งปัญหา" }).click();
    await ap.waitForURL("**/chat/admin/reports**");
    const row = ap.getByTestId("admin-report").filter({ hasText: msg });
    await expect(row).toBeVisible();
    await expect(row.locator(".admin-report-head time")).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    await expect(row.getByTestId("report-ref")).toHaveText(/^#[0-9a-f]{8}$/); // #report-auto-close: รหัสสำหรับ "Fixes report #…" ใน PR
    await expect(row.locator(".admin-report-who")).toContainText("ผู้แจ้ง");
    await expect(row).toContainText("เข้าใช้ครั้งแรก");
    await expect(row).toContainText("มาจากไหน");
    await row.scrollIntoViewIfNeeded();
    const img = row.locator(".feedback-images img");
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true);
    expect(await ap.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    for (const b of await row.locator(".report-state .chip").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await ap.screenshot({ path: `${SHOTS}/list-${w}.png` });
    if (w === 1280) {
      await row.getByTestId("state-reviewing").click();
      await expect(row.getByTestId("state-reviewing")).toHaveAttribute("aria-pressed", "true");
      await ap.getByTestId("tab-reviewing").click();
      await expect(ap.getByTestId("admin-report").filter({ hasText: msg })).toBeVisible();
      const r2 = ap.getByTestId("admin-report").filter({ hasText: msg });
      await r2.getByTestId("state-fixed").click();
      await expect(r2).toHaveCount(0); // อยู่แท็บกำลังดู: แก้แล้ว = ออกจากแท็บนี้
      await ap.getByTestId("tab-fixed").click();
      await expect(ap.getByTestId("admin-report").filter({ hasText: msg }).locator(".badge")).toHaveText("แก้แล้ว");
      await ap.screenshot({ path: `${SHOTS}/fixed-1280.png` });
      // คิวเก่าในหน้า /admin ไม่มีเรื่องที่แก้แล้ว
      await ap.goto(`${BASE}/chat/admin`);
      await expect(ap.locator(".row", { hasText: msg })).toHaveCount(0);
    }
    await a.close();
  }
});

test("#report-reply: แอดมินตอบ 'แก้แล้ว' → ผู้แจ้งเห็นในแชทผู้ช่วย + กด ยังไม่ได้ แนบรูปใหม่ → แอดมินเห็นอาการล่าสุด เรื่องเปิดกลับ", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  mkdirSync(SHOTS, { recursive: true });
  const msg = `report-reply e2e ${Date.now()}`;
  const c = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ton.json` });
  await c.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const p = await c.newPage();
  await p.goto(`${BASE}/chat/settings/report`);
  const form = p.getByTestId("report-problem");
  await expect(form.locator(".report-auto span").nth(2)).toHaveText(/\d/); // โหลด error ล่าสุดแล้ว = hydrate เสร็จ (กรอกก่อนนี้ค่าหาย)
  await form.locator("textarea").fill(msg);
  const res = p.waitForResponse((r) => r.url().includes("/api/report-problem") && r.request().method() === "POST");
  await form.locator("button.btn-primary").click();
  expect((await res).status()).toBe(201);

  const a = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 }, storageState: `${STATE}/nok.json` });
  await a.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const ap = await a.newPage();
  await ap.goto(`${BASE}/chat/admin/reports?s=new`);
  const row = ap.getByTestId("admin-report").filter({ hasText: msg });
  await row.getByTestId("report-reply").locator("summary").click();
  await row.getByTestId("reply-template").selectOption("fixed");
  await expect(row.locator(".report-reply-preview")).toContainText("แก้ปัญหาที่คุณแจ้งแล้ว");
  await ap.screenshot({ path: `${SHOTS}/reply-1280.png` });
  const sent = ap.waitForResponse((r) => r.url().includes("/reply") && r.request().method() === "POST");
  await row.getByTestId("reply-send").click();
  expect((await sent).status()).toBe(200);

  // ผู้แจ้ง: แชทผู้ช่วย (ปักหมุด) มีข้อความจากทีม Arena + ปุ่ม
  await p.goto(`${BASE}/chat/support`);
  const accept = p.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  const team = p.locator('.support-msg[data-role="admin"]').filter({ hasText: "แก้ปัญหาที่คุณแจ้งแล้ว" }).last();
  await expect(team).toContainText("ทีม AaiixZ");
  await expect(team.getByTestId("report-works")).toBeVisible();
  for (const b of await team.locator(".report-outcome button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await p.screenshot({ path: `${SHOTS}/user-fixed-384.png` });
  await team.getByTestId("report-not-yet").click();
  await team.locator("textarea").fill("ยังกดไม่ได้เหมือนเดิม");
  await team.getByTestId("report-notyet-images").setInputFiles([{ name: "now.png", mimeType: "image/png", buffer: await p.screenshot({ type: "png" }) }]);
  await expect(team.getByTestId("report-notyet-count")).toHaveText("1 / 3");
  const nf = p.waitForResponse((r) => r.url().includes("/not-fixed"));
  await team.getByTestId("report-notyet-send").click();
  expect((await nf).status()).toBe(200);
  await expect(p.locator('.support-msg[data-role="system"]').last()).toContainText("ส่งอาการล่าสุดให้ทีม AaiixZ แล้ว");
  await expect(team.getByTestId("report-works")).toHaveCount(0);
  await p.screenshot({ path: `${SHOTS}/user-notyet-384.png` });
  await c.close();

  // แอดมิน: เรื่องกลับมาแท็บใหม่ บนสุด + อาการล่าสุด + รูป
  await ap.goto(`${BASE}/chat/admin/reports?s=new`);
  // เทสต์อื่นที่รันพร้อมกันอาจแจ้งเรื่องใหม่มาอยู่บนกว่า → หาเรื่องของเราในแท็บ "ใหม่" (ไม่ยึดว่าเป็นแถวแรก)
  const first = ap.getByTestId("admin-report").filter({ hasText: msg });
  await expect(first).toHaveCount(1);
  await expect(first.getByTestId("report-flow")).toContainText("ผู้ใช้บอกว่ายังไม่ได้");
  const fu = first.getByTestId("report-followups");
  await expect(fu).toContainText("ยังกดไม่ได้เหมือนเดิม");
  await fu.scrollIntoViewIfNeeded();
  await expect.poll(() => fu.locator("img").first().evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true);
  await ap.screenshot({ path: `${SHOTS}/reopened-1280.png` });
  await a.close();
});

test("#report-dedupe: 2 คนแจ้งเรื่องเดียวกัน → แถวเดียว '2 คนแจ้ง' + คิว DEV + รายงานที่รวมไว้ · แยกออกได้", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  mkdirSync(SHOTS, { recursive: true });
  // ข้อความไม่ซ้ำกับรอบก่อน (DB e2e ในเครื่องเก็บข้ามรอบ) · 2 คนพิมพ์เหมือนกัน = คำซ้ำ 100%
  const rnd = () => Math.random().toString(36).slice(2, 8);
  const msg = `dedupe ${rnd()} ${rnd()} ${rnd()}`;
  for (const who of ["ton", "qa"]) {
    const c = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json` });
    const p = await c.newPage();
    await p.goto(`${BASE}/chat/settings/report`);
    const form = p.getByTestId("report-problem");
    await expect(form.locator(".report-auto span").nth(2)).toHaveText(/\d/); // hydrate เสร็จ
    await form.locator("textarea").fill(msg);
    await expect(form.locator("textarea")).toHaveValue(msg);
    const res = p.waitForResponse((r) => r.url().includes("/api/report-problem") && r.request().method() === "POST");
    await form.locator("button.btn-primary").click();
    expect((await res).status()).toBe(201);
    await c.close();
  }
  const a = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 }, storageState: `${STATE}/nok.json` });
  await a.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const ap = await a.newPage();
  await ap.goto(`${BASE}/chat/admin/reports?s=new`);
  const rows = ap.getByTestId("admin-report").filter({ hasText: msg });
  await expect(rows).toHaveCount(1);
  await expect(rows.getByTestId("report-people")).toHaveText("2 คนแจ้ง");
  await expect(rows.getByTestId("report-devq")).toBeVisible();
  await expect(ap.getByTestId("admin-report").first()).toContainText(msg); // คนแจ้งมากสุด = บนสุด
  await rows.getByTestId("report-members").locator("summary").click();
  await expect(rows.getByTestId("report-member")).toHaveCount(1);
  await rows.scrollIntoViewIfNeeded();
  await ap.screenshot({ path: `${SHOTS}/group-1280.png` });
  const split = ap.waitForResponse((r) => r.url().includes("/split") && r.request().method() === "POST");
  await rows.getByTestId("report-split").click();
  expect((await split).status()).toBe(200);
  await expect(ap.getByTestId("admin-report").filter({ hasText: msg })).toHaveCount(2);
  await a.close();
});
