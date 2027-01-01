/**
 * #esport-ai-media — ผู้ช่วย AI (mock · Chromium · กล้อง/ไมค์จำลอง · 384px)
 * แตะชื่อหัวแชท = เปลี่ยนชื่อ · แนบรูป/PDF (แจ้งก่อนส่งครั้งแรก) · ไฟล์อื่น = อ่านไม่ได้ · ถามวิธีใช้ = ตอบจากคู่มือ /help
 * วิดีโอคอล: ขอกล้องหลังกดเท่านั้น · ภาพนิ่ง 1 เฟรม/คำถาม · หุ่นตามสถานะ · วางสาย
 * (ผู้เยาว์ปิดการส่งภาพกล้อง: ทดสอบใน test/ai-media.test.ts — E2E ไม่มีบัญชีผู้เยาว์ที่ใช้งานได้)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/ai-media";
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "กล้อง/ไมค์จำลอง + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

async function open(locale = "th") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/qc.json`, permissions: ["microphone", "camera"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __voiceAutoStopMs: number; __gum: { audio: number; video: number } };
    w.__voiceAutoStopMs = 1200;
    w.__gum = { audio: 0, video: 0 };
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (c?.video ? w.__gum.video++ : w.__gum.audio++, gum(c));
    const fake = {
      getVoices: () => [{ lang: "th-TH", name: "Thai" }],
      cancel: () => {},
      speak: (u: SpeechSynthesisUtterance) => {
        setTimeout(() => u.onstart?.(new Event("start") as SpeechSynthesisEvent), 10);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 400);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: fake });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/support`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  await page.waitForSelector('.composer [data-testid="plus-btn"]');
  return { ctx, page };
}
const aiMsgs = (p: Page) => p.locator('.support-msg[data-role="ai"]:not(.streaming)');
async function send(p: Page, q: string) {
  const n = await aiMsgs(p).count();
  if (q) await p.fill(".composer textarea", q);
  await p.locator('.composer button[type="submit"]').click();
  await expect(aiMsgs(p)).toHaveCount(n + 1, { timeout: 15_000 });
  return aiMsgs(p).last();
}
/** #ai-composer-same: เลือกไฟล์ผ่านแถวในแผ่น + เหมือนผู้ใช้ (แตะแถว = ปิดแผ่น + เปิดตัวเลือกไฟล์) */
async function choose(p: Page, row: string, file: Parameters<import("@playwright/test").FileChooser["setFiles"]>[0]) {
  if (!(await p.getByTestId("plus-sheet").isVisible())) await p.locator('.composer [data-testid="plus-btn"]').click();
  const fc = p.waitForEvent("filechooser");
  await p.getByTestId(row).click();
  await (await fc).setFiles(file);
}
const gum = (p: Page) => p.evaluate(() => (window as unknown as { __gum: { audio: number; video: number } }).__gum);

test("แตะชื่อที่หัวแชท = เปลี่ยนชื่อทันที · ชื่อแอบอ้างแอดมินไม่ได้", async () => {
  const { ctx, page } = await open();
  await page.locator('[data-testid="asst-title"]').click();
  const input = page.locator('[data-testid="asst-rename"] input');
  await input.fill("แอดมิน");
  await input.press("Enter");
  await expect(page.locator('[data-testid="asst-rename"] [role="alert"]')).toHaveText("ใช้ชื่อนี้ไม่ได้");
  await input.fill("Bolt");
  await page.screenshot({ path: `${SHOTS}/rename-384.png` });
  await input.press("Enter");
  await expect(page.locator('[data-testid="asst-title"]')).toContainText("Bolt");
  await page.reload();
  await expect(page.locator('[data-testid="asst-title"]')).toContainText("Bolt");
  await ctx.close();
});

test("แนบรูป: แจ้งส่งไป Anthropic ครั้งแรก → ย่อในเครื่อง → AI ตอบเรื่องรูป · รูปในแชทผ่าน URL สุ่ม", async () => {
  const { ctx, page } = await open();
  await page.locator('.composer [data-testid="plus-btn"]').click();
  await expect(page.locator('[data-testid="plus-sheet"]')).toBeVisible();
  await expect(page.locator('[data-testid="media-left"]')).toContainText("รูป 10");
  await page.screenshot({ path: `${SHOTS}/attach-menu-384.png` });
  await choose(page, "plus-library", { name: "screen.png", mimeType: "image/png", buffer: readFileSync("public/icons/icon-512.png") });
  await expect(page.locator('[data-testid="media-notice"]')).toContainText("Anthropic");
  await page.screenshot({ path: `${SHOTS}/notice-384.png` });
  const up = page.waitForResponse((r) => r.url().includes("/chat/api/support/media?kind=image"));
  await page.locator('[data-testid="media-notice"] .btn-primary').click();
  const res = await up;
  expect(res.status()).toBe(201);
  expect(res.request().headers()["content-type"]).toBe("image/jpeg"); // ย่อ/แปลงในเครื่องแล้ว
  await expect(page.locator('[data-testid="media-pending"] img')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/pending-384.png` });
  const r = await send(page, "นี่คือรูปอะไร");
  await expect(r).toContainText("ในรูปนี้");
  const img = page.locator('.support-msg[data-role="user"] [data-testid="att-image"]').last();
  await expect(img).toHaveAttribute("src", /^\/chat\/m\/s\/[0-9a-f-]{36}\.jpg$/);
  expect(await img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/image-answer-384.png` });
  await ctx.close();
});

test("#ai-ask-screenshot คอม: + → ถามจากรูปหน้าจอ → เลือกจอ (จำลอง) จับ 1 เฟรม → แนบด้วยระบบรูปเดิม + คำถามตั้งต้น → AI ตอบเรื่องรูป", async () => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 800 }, storageState: `${STATE}/qc.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    // หน้าต่างเลือกจอของเบราว์เซอร์จำลอง: คืนสตรีมจาก canvas (จอสีม่วง + ข้อความ error)
    const w = window as unknown as { __shots: number; __shotStopped: boolean };
    w.__shots = 0;
    w.__shotStopped = false;
    navigator.mediaDevices.getDisplayMedia = async () => {
      w.__shots++;
      const c = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
      const g = c.getContext("2d")!;
      const paint = () => {
        g.fillStyle = "#5b21b6";
        g.fillRect(0, 0, 640, 360);
        g.fillStyle = "#fff";
        g.font = "32px sans-serif";
        g.fillText("Error 500", 40, 180);
      };
      paint();
      const s = c.captureStream(10);
      const t = setInterval(paint, 50);
      s.getVideoTracks()[0].addEventListener("ended", () => clearInterval(t));
      const stop = s.getVideoTracks()[0].stop.bind(s.getVideoTracks()[0]);
      s.getVideoTracks()[0].stop = () => ((w.__shotStopped = true), clearInterval(t), stop());
      return s;
    };
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/support`);
  await page.waitForSelector('.composer [data-testid="plus-btn"]');
  await page.locator('.composer [data-testid="plus-btn"]').click();
  await expect(page.getByTestId("plus-screenshot")).toHaveText(/ถามจากรูปหน้าจอ/);
  await page.screenshot({ path: `${SHOTS}/screenshot-menu-1280.png` });
  const up = page.waitForResponse((r) => r.url().includes("/chat/api/support/media?kind=image"));
  await page.getByTestId("plus-screenshot").click();
  const notice = page.locator('[data-testid="media-notice"] .btn-primary');
  await Promise.race([notice.waitFor().then(() => notice.click()), up]);
  expect((await up).status()).toBe(201);
  await expect(page.locator('[data-testid="media-pending"] img')).toBeVisible();
  await expect(page.locator(".composer textarea")).toHaveValue(/ภาพหน้าจอนี้/);
  expect(await page.evaluate(() => { const w = window as unknown as { __shots: number; __shotStopped: boolean }; return { shots: w.__shots, stopped: w.__shotStopped }; })).toEqual({ shots: 1, stopped: true }); // หยุดแชร์จอทันที
  await page.screenshot({ path: `${SHOTS}/screenshot-pending-1280.png` });
  const r = await send(page, "");
  await expect(r).toContainText("ในรูปนี้");
  await ctx.close();
});

test("#ai-ask-screenshot มือถือ: ไม่มีจับจอ → เปิดคลังรูป + คำแนะนำถ่ายหน้าจอ + คำถามตั้งต้น", async () => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, hasTouch: true, isMobile: true, storageState: `${STATE}/qc.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/support`);
  await page.waitForSelector('.composer [data-testid="plus-btn"]');
  await page.locator('.composer [data-testid="plus-btn"]').click();
  const fc = page.waitForEvent("filechooser");
  await page.getByTestId("plus-screenshot").click();
  const chooser = await fc;
  expect(await chooser.element().getAttribute("data-testid")).toBe("pick-photo");
  await expect(page.getByTestId("shot-hint")).toContainText("คลังรูป");
  await expect(page.locator(".composer textarea")).toHaveValue(/ภาพหน้าจอนี้/);
  await page.screenshot({ path: `${SHOTS}/screenshot-mobile-384.png` });
  await chooser.setFiles({ name: "Screenshot.png", mimeType: "image/png", buffer: readFileSync("public/icons/icon-512.png") });
  await expect(page.locator('[data-testid="media-pending"] img')).toBeVisible();
  await expect(page.getByTestId("shot-hint")).toBeHidden();
  await ctx.close();
});

test("แนบ PDF → ชื่อ + จำนวนหน้า → AI อ่าน · ไฟล์ชนิดอื่น = บอกว่ายังอ่านไม่ได้ (ไม่อัปโหลด)", async () => {
  const { ctx, page } = await open();
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 2 >>\nendobj\n3 0 obj\n<< /Type /Page >>\nendobj\n4 0 obj\n<< /Type /Page >>\nendobj\n%%EOF");
  await choose(page, "plus-file", { name: "ตารางแข่ง.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.locator('[data-testid="media-pending"] [data-testid="att-pdf"]')).toContainText("2 หน้า");
  await expect(await send(page, "สรุปให้หน่อย")).toContainText("PDF");
  await expect(page.locator('.support-msg[data-role="user"] [data-testid="att-pdf"]').last()).toContainText("ตารางแข่ง.pdf");
  let uploads = 0;
  page.on("request", (r) => r.url().includes("/chat/api/support/media?") && uploads++);
  await choose(page, "plus-file", { name: "game.zip", mimeType: "application/zip", buffer: Buffer.from("PK\u0003\u0004") });
  await expect(page.locator('[data-testid="media-error"]')).toContainText("ยังอ่านไฟล์ชนิดนี้ไม่ได้");
  expect(uploads).toBe(0);
  await page.screenshot({ path: `${SHOTS}/pdf-and-unsupported-384.png` });
  await ctx.close();
});

test("ถามวิธีใช้แอป \"รูปไมค์ข้างๆใช้ทำอะไร\" → ตอบจากคู่มือ /help (ไม่ส่งต่อแอดมิน)", async () => {
  const { ctx, page } = await open();
  const r = await send(page, "รูปไมค์ข้างๆใช้ทำอะไร");
  await expect(r).toContainText("ไมค์");
  await expect(r).toContainText("/help#assistant");
  await expect(page.locator(".support-face .badge[data-status]")).toHaveAttribute("data-status", "ai");
  await page.screenshot({ path: `${SHOTS}/guide-answer-384.png` });
  await ctx.close();
});

test("วิดีโอคอลกับผู้ช่วย: จอเต็ม · ฟังทันที · กล้องขอสิทธิ์เมื่อกดเท่านั้น → ภาพนิ่ง 1 เฟรม/คำถาม → AI ดูภาพ · วางสาย", async () => {
  const { ctx, page } = await open();
  expect(await gum(page)).toEqual({ audio: 0, video: 0 });
  await page.locator('[data-testid="asst-call"]').click();
  const screen = page.locator('[data-testid="asst-call-screen"]');
  await expect(screen).toBeVisible();
  await expect(page.locator('[data-testid="call-left"]')).toContainText("20 นาที");
  await expect(page.locator('[data-testid="call-phase"]')).toHaveAttribute("data-phase", "listening");
  await expect(screen.locator('.robot[data-eye="listen"]')).toBeVisible();
  expect((await gum(page)).video).toBe(0); // ยังไม่ขอกล้อง
  // ปุ่มลำโพงอยู่ซ้ายสุดของแถบสาย (ลำโพง · ไมค์ · กล้อง · วางสาย · #esport-call-speaker)
  await expect(screen.locator(".asst-call-bar button").first()).toHaveAttribute("data-testid", "call-speaker");
  await page.screenshot({ path: `${SHOTS}/call-listening-384.png` });
  // เปิดกล้อง → คำถามถัดไปแนบภาพนิ่ง 1 เฟรม
  const frame = page.waitForResponse((r) => r.url().includes("/chat/api/support/media?kind=frame"), { timeout: 20_000 });
  await page.locator('[data-testid="call-camera"]').click();
  await expect(page.locator('[data-testid="call-self"]')).toBeVisible();
  expect((await gum(page)).video).toBe(1);
  expect((await frame).status()).toBe(201);
  await expect(page.locator('.support-msg[data-role="ai"]').last()).toContainText("ในรูปนี้", { timeout: 20_000 });
  await expect(page.locator('[data-testid="frames-sent"]')).toHaveAttribute("data-n", /[1-9]/);
  await page.screenshot({ path: `${SHOTS}/call-camera-384.png` });
  await page.locator('[data-testid="call-end"]').click();
  await expect(screen).toHaveCount(0);
  // ภาพกล้องไม่แสดงซ้ำในแชท (ลบภาพหลังตอบ) — มีแค่ป้าย "ภาพจากกล้อง"
  await expect(page.locator('.support-msg[data-role="user"] [data-testid="att-frame"]').first()).toContainText("ภาพจากกล้อง");
  expect(await page.locator('.support-msg [data-testid="att-image"][src*="/chat/m/s/"]').count()).toBe(2); // รูปที่แนบเอง (ข้อแนบรูป + ข้อถามจากรูปหน้าจอ) เท่านั้น
  await page.screenshot({ path: `${SHOTS}/call-ended-384.png` });
  await ctx.close();
});

test("คู่มือ /help มีหัวข้อผู้ช่วย AI (ไมค์ · แนบไฟล์ · วิดีโอคอล · ความจำ)", async () => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/help#assistant`);
  const sec = page.locator("section#assistant");
  await expect(sec.locator("h2")).toContainText("คุยกับน้อง AaiixZ");
  await expect(sec.locator(".guide-steps li")).toHaveCount(3);
  await expect(sec.locator('.guide-icon[aria-label="ไมค์ (คุยด้วยเสียง)"]')).toBeVisible();
  await ctx.close();
});
