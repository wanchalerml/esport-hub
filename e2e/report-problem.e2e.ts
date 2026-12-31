/**
 * #report-problem — ตั้งค่า → แจ้งปัญหา: พิมพ์ + แนบรูปหน้าจอ (เลือกเอง ≤ 3) → ส่ง (แนบเวอร์ชัน/เบราว์เซอร์/OS/error ล่าสุดอัตโนมัติ)
 * → แอดมินเห็นในรายการพร้อมรูปย่อ + รหัส error · รูปเปิดได้เฉพาะแอดมิน · 384 + 1280
 */
import { expect, test } from "@playwright/test";

const BASE = "https://localhost:8790";
const STATE = ".e2e/state";
const SHOTS = "docs/review/report-problem";
test.describe.configure({ mode: "serial" });

test("ผู้ใช้แจ้งปัญหา + รูปหน้าจอ 2 รูป → แอดมินเห็นรายการ รูปย่อ และ error ล่าสุด", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ไหลหลัก Chromium · เบราว์เซอร์อื่นตรวจหน้าฟอร์มด้านล่าง");
  const msg = `e2e แจ้งปัญหา ${Date.now()}`;
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ton.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const p = await ctx.newPage();
  // มี error ล่าสุดของผู้ใช้ 1 ตัว (ส่งแบบเดียวกับหน้าเว็บ)
  await p.goto(`${BASE}/chat/settings`);
  await expect(p.locator('a[href$="/settings/report"]:visible').first()).toBeVisible();
  const csrf = (await ctx.cookies()).find((c) => c.name === "__Host-eh_csrf")!.value;
  await p.request.post(`${BASE}/chat/api/client-errors`, { headers: { "x-csrf-token": csrf, Origin: BASE }, data: { area: "voice", code: "e2e_report_code", page: "/chat/c/x" } });

  await p.locator('a[href$="/settings/report"]:visible').first().click();
  const form = p.getByTestId("report-problem");
  await expect(form).toBeVisible();
  await expect(form.locator(".report-auto")).toContainText(/[1-5] /); // มี error ล่าสุดอย่างน้อย 1 (≤ 5) · โหลดเสร็จแล้ว
  await form.locator("textarea").fill(msg);
  const shot1 = await p.screenshot({ type: "jpeg", quality: 60 });
  const shot2 = await p.screenshot({ type: "png" });
  await form.getByTestId("report-images").setInputFiles([
    { name: "a.jpg", mimeType: "image/jpeg", buffer: shot1 },
    { name: "b.png", mimeType: "image/png", buffer: shot2 },
  ]);
  await expect(form.locator(".report-thumb")).toHaveCount(2);
  await expect.poll(() => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await form.screenshot({ path: `${SHOTS}/form-384.png` });
  const res = p.waitForResponse((r) => r.url().includes("/api/report-problem") && r.request().method() === "POST");
  await form.locator("button.btn-primary").click();
  expect((await res).status()).toBe(201);
  await expect(form.getByRole("status")).toBeVisible();
  await expect(form.locator(".report-thumb")).toHaveCount(0);

  // ผู้ใช้ทั่วไปเปิดรูปไม่ได้
  const mine = (await (await res).json()) as { id: string };
  expect((await p.request.get(`${BASE}/chat/api/admin/feedback/${mine.id}/images/1`)).status()).toBe(403);
  await ctx.close();

  // แอดมิน (nok) 1280
  const a = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 }, storageState: `${STATE}/nok.json` });
  await a.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const ap = await a.newPage();
  await ap.goto(`${BASE}/chat/admin`);
  const row = ap.locator(".row", { hasText: msg });
  await expect(row).toBeVisible();
  await expect(row).toContainText("voice:e2e_report_code");
  await expect(row).toContainText("Chrome");
  const imgs = row.locator(".feedback-images img");
  await expect(imgs).toHaveCount(2);
  await row.scrollIntoViewIfNeeded(); // รูปย่อ loading=lazy
  const src = await imgs.first().getAttribute("src");
  const r1 = await ap.request.get(`${BASE}${src}`);
  expect(r1.status()).toBe(200);
  expect(r1.headers()["content-type"]).toBe("image/jpeg");
  await expect.poll(() => imgs.evaluateAll((els) => els.every((e) => (e as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await row.scrollIntoViewIfNeeded();
  await row.screenshot({ path: `${SHOTS}/admin-1280.png` });
  await a.close();
});

test("หน้าแจ้งปัญหาแสดงได้ทุกเบราว์เซอร์ (384) ไม่ล้นจอ", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ton.json` });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/chat/settings/report`);
  await expect(p.getByTestId("report-problem")).toBeVisible();
  await expect(p.getByTestId("report-images")).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
  await expect.poll(() => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await ctx.close();
});
