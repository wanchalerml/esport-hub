/**
 * #qr-scan-ios (Kelvin 9 ธ.ค. "iPhone scan qr ไม่ได้"): สแกนในแอปไม่พึ่ง BarcodeDetector (Safari ไม่มี) → jsQR
 * กล้องจำลอง = canvas.captureStream() วาด QR · เลือกรูป QR · ลิงก์อื่น/รูปไม่มี QR · ไม่อนุญาตกล้อง · ปิดกล้องเมื่อเลิก · Chromium + WebKit
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import qrcode from "qrcode-generator";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/qr-scan";

const matrix = (text: string) => {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (q.isDark(r, c) ? 1 : 0)));
};

/** ลิงก์เชิญจริงของ ton (ล็อกอินเป็น ton ดึงผ่าน API) */
async function tonLink(b: Browser): Promise<string> {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/ton.json` });
  const r = await ctx.request.get(`${BASE}/chat/api/friends`);
  const token = ((await r.json()) as { link: { token: string } }).link.token;
  await ctx.close();
  return token;
}

/** หน้า /friends/add แบบ iPhone/Safari: ไม่มี BarcodeDetector · กล้อง = canvas ที่วาด QR (qr = null → ไม่ให้สิทธิ์กล้อง) */
async function open(b: Browser, qr: number[][] | null | "none") {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.addInitScript((m) => {
    const w = window as unknown as { BarcodeDetector?: unknown; __tracks: number; __stopped: number };
    delete w.BarcodeDetector;
    w.__tracks = 0;
    w.__stopped = 0;
    const protoStop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function (this: MediaStreamTrack) {
      w.__stopped++;
      return protoStop.call(this);
    };
    // แทนที่บน prototype (WebKit ไม่ใช้ค่าที่ตั้งบน navigator.mediaDevices ตรง ๆ — log CI: captureStream ใช้ได้ แต่ getUserMedia จริงถูกเรียก)
    MediaDevices.prototype.getUserMedia = async function () {
      if (m === null) throw new DOMException("denied", "NotAllowedError");
      if (m === "none") throw new DOMException("no camera", "NotFoundError");
      const cell = 8;
      const size = (m.length + 8) * cell;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const g = c.getContext("2d")!;
      const draw = () => {
        g.fillStyle = "#fff";
        g.fillRect(0, 0, size, size);
        g.fillStyle = "#000";
        m.forEach((row, r) => row.forEach((d, col) => d && g.fillRect((col + 4) * cell, (r + 4) * cell, cell, cell)));
        requestAnimationFrame(draw);
      };
      draw();
      const s = c.captureStream(15);
      w.__tracks += s.getTracks().length;
      return s;
    };
  }, qr);
  await page.goto(`${BASE}/chat/friends/add`);
  return { ctx, page };
}

/** PNG ของ QR (วาดใน browser) สำหรับ "เลือกรูป QR" */
async function png(page: Page, m: number[][] | null): Promise<Buffer> {
  const url = await page.evaluate((mm) => {
    const cell = 6;
    const n = mm ? mm.length : 30;
    const size = (n + 8) * cell;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "#000";
    mm?.forEach((row, r) => row.forEach((d, col) => d && g.fillRect((col + 4) * cell, (r + 4) * cell, cell, cell)));
    return c.toDataURL("image/png");
  }, m);
  return Buffer.from(url.split(",")[1], "base64");
}

test("กล้อง (ไม่มี BarcodeDetector แบบ iPhone) → อ่าน QR ลิงก์เชิญ → เปิด /f/<token>", async ({ browser }) => {
  const token = await tonLink(browser);
  const { ctx, page } = await open(browser, matrix(`https://arena.aaiixz.com/f/${token}`));
  await page.getByTestId("scan-btn").click();
  await page.waitForURL(`**/chat/f/${token}`, { timeout: 15_000 });
  await ctx.close();
});

test("หน้าสแกน 384px: วิดีโอ playsinline/muted/autoplay · ปุ่มหยุด = ปิดกล้อง", async ({ browser }) => {
  const { ctx, page } = await open(browser, matrix("https://example.com/not-ours"));
  await page.getByTestId("scan-btn").click();
  const v = page.getByTestId("scan-video");
  await expect(v).toBeVisible();
  // Firefox ไม่มี property playsInline → ตรวจ attribute (iPhone อ่านจาก attribute)
  expect(await v.evaluate((e: HTMLVideoElement) => [e.hasAttribute("playsinline"), e.muted, e.autoplay])).toEqual([true, true, true]);
  await expect(page.getByTestId("scan-note")).toHaveText("QR นี้ไม่ใช่ลิงก์เพิ่มเพื่อน AaiixZ Chat");
  expect(page.url()).toContain("/friends/add");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect(v).toBeInViewport({ ratio: 0.6 }); // เลื่อนมาให้เห็นกรอบสแกนเอง
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/scanning-384.png` });
  await page.getByTestId("scan-stop").click();
  await expect(v).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __stopped: number; __tracks: number }).__stopped)).toBeGreaterThanOrEqual(1);
  await ctx.close();
});

test("เลือกรูป QR: ลิงก์เชิญ → /f/<token> · ลิงก์อื่น/รูปไม่มี QR = ข้อความ", async ({ browser }) => {
  const token = await tonLink(browser);
  const { ctx, page } = await open(browser, null);
  // #chat-pr-sweep-decision: "เลือกรูป QR" = ปุ่มหลัก อยู่ก่อนปุ่มกล้องสด
  const pick = page.getByTestId("scan-pick");
  await expect(pick).toHaveClass(/btn-primary/);
  await expect(page.getByTestId("scan-btn")).not.toHaveClass(/btn-primary/);
  await expect(pick).toBeVisible();
  // ปุ่มเลือกรูปมาก่อนปุ่มกล้องสดในหน้า (ลำดับ DOM = ลำดับที่เห็น/ที่โปรแกรมอ่านจออ่าน)
  expect(
    await page.evaluate(() => {
      const a = document.querySelector('[data-testid="scan-pick"]')!;
      const b = document.querySelector('[data-testid="scan-btn"]')!;
      return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  const file = page.getByTestId("scan-file");
  await file.setInputFiles({ name: "blank.png", mimeType: "image/png", buffer: await png(page, null) });
  await expect(page.getByTestId("scan-note")).toHaveText("ไม่พบ QR ในรูปนี้ ลองรูปที่ชัดขึ้น");
  await file.setInputFiles({ name: "other.png", mimeType: "image/png", buffer: await png(page, matrix("https://example.com/f/AbCdEfGh12345678")) });
  await expect(page.getByTestId("scan-note")).toHaveText("QR นี้ไม่ใช่ลิงก์เพิ่มเพื่อน AaiixZ Chat");
  await file.setInputFiles({ name: "friend.png", mimeType: "image/png", buffer: await png(page, matrix(`https://app.aaiixz.com/chat/f/${token}`)) });
  await page.waitForURL(`**/chat/f/${token}`, { timeout: 15_000 });
  await ctx.close();
});

test("ไม่อนุญาตกล้อง → วิธีเปิดสิทธิ์ iPhone + ปุ่มเลือกรูป · ไม่มีกล้อง → ข้อความ", async ({ browser }) => {
  const denied = await open(browser, null);
  // หลักฐานสำหรับ WebKit: สร้างกล้องจำลองจาก canvas (captureStream) ได้ไหมในเบราว์เซอร์นี้
  const cap = await denied.page.evaluate(() => {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      c.getContext("2d")!.fillRect(0, 0, 8, 8);
      const s = (c as HTMLCanvasElement & { captureStream?: (f: number) => MediaStream }).captureStream?.(15);
      return s ? `ok tracks=${s.getVideoTracks().length}` : "no captureStream";
    } catch (e) {
      return `throws ${(e as Error).name}`;
    }
  });
  test.info().annotations.push({ type: "canvas-capture", description: cap });
  console.log(`[canvas-capture] ${test.info().project.name}: ${cap}`);
  await denied.page.getByTestId("scan-btn").click();
  await expect(denied.page.getByTestId("scan-note")).toContainText("ตั้งค่า > Safari > กล้อง");
  await expect(denied.page.getByTestId("scan-pick")).toBeVisible();
  await denied.page.screenshot({ path: `${SHOTS}/camera-blocked-384.png` });
  await denied.ctx.close();
  const none = await open(browser, "none");
  await none.page.getByTestId("scan-btn").click();
  await expect(none.page.getByTestId("scan-note")).toContainText("ไม่พบกล้อง");
  await none.ctx.close();
});
