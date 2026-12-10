/**
 * #kool-stop-answer — ปุ่ม "หยุดตอบ" บนจอคอล KOOL (mock · Chromium · ไมค์จำลอง · 360/412)
 * - โผล่เฉพาะตอนคิด/พูด · ■ + ข้อความ · แตะได้ ≥ 44px · ไม่ทับปุ่มวางสาย · 6 ภาษา
 * - กดตอนพูด → เสียงหยุด (speechSynthesis.cancel) < 150ms + ป้าย "กำลังฟัง..." ทันที → ไมค์ฟังต่อ
 * - กดตอนคิด → ยกเลิกคำขอ AI · คำตอบครึ่งเดียวไม่บันทึก (ไม่นับเป็นคำตอบเต็ม)
 * (Android/iOS จริง: ทดสอบมือตาม PR · barge-in ปิดใน E2E เพราะไมค์จำลองดังต่อเนื่อง)
 */
import { mkdirSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/kool-stop-answer";
const LABEL: Record<string, string> = { th: "หยุดตอบ", en: "Stop answer", "zh-Hans": "停止回答", ko: "답변 중지", lo: "ຢຸດຕອບ", vi: "Dừng trả lời" };
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

type W = { __voiceAutoStopMs: number; __cancelAt: number; __speakMs: number };
async function open(locale: string, width: number, question: string, speakMs = 8000) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 800 }, storageState: `${STATE}/qd.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript((ms) => {
    const w = window as unknown as W;
    w.__voiceAutoStopMs = 900;
    w.__cancelAt = 0;
    w.__speakMs = ms;
    let cur: SpeechSynthesisUtterance | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // เสียงเบราว์เซอร์จำลอง: พูดนาน (ให้มีเวลากดหยุด) · cancel = จบทันทีแบบของจริง
    const fake = {
      getVoices: () => ["th-TH", "en-US", "zh-CN", "ko-KR", "lo-LA", "vi-VN"].map((lang) => ({ lang, name: lang })),
      cancel: () => {
        if (!cur) return;
        w.__cancelAt = performance.now();
        clearTimeout(timer);
        const u = cur;
        cur = null;
        u.onend?.(new Event("end") as SpeechSynthesisEvent);
      },
      speak: (u: SpeechSynthesisUtterance) => {
        cur = u;
        setTimeout(() => u.onstart?.(new Event("start") as SpeechSynthesisEvent), 10);
        timer = setTimeout(() => cur === u && ((cur = null), u.onend?.(new Event("end") as SpeechSynthesisEvent)), w.__speakMs);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: fake });
  }, speakMs);
  const page = await ctx.newPage();
  // ถอดเสียงจำลอง = คำถามที่กำหนด · TTS = 204 (ให้เบราว์เซอร์พูด ทุกภาษา)
  await page.route("**/chat/api/support/voice/transcribe**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ text: question }) }));
  await page.route("**/chat/api/support/voice/tts", (r) => r.fulfill({ status: 204 }));
  await page.goto(`${BASE}/support`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  await page.waitForSelector('[data-testid="asst-call"]');
  await page.locator('[data-testid="asst-call"]').click();
  await expect(page.locator('[data-testid="asst-call-screen"]')).toBeVisible();
  return { ctx, page };
}
const phase = (p: Page) => p.locator('[data-testid="call-phase"]');

/** กดปุ่มในหน้าเว็บแล้ววัดเวลา: เสียงหยุด (cancel) + ป้ายเปลี่ยนเป็น listening */
async function clickAndTime(p: Page) {
  return p.evaluate(
    () =>
      new Promise<{ cancel: number; label: number }>((resolve) => {
        const w = window as unknown as W;
        const badge = document.querySelector('[data-testid="call-phase"]')!;
        const t0 = performance.now();
        const done = () => resolve({ cancel: w.__cancelAt ? w.__cancelAt - t0 : -1, label: performance.now() - t0 });
        const mo = new MutationObserver(() => badge.getAttribute("data-phase") === "listening" && (mo.disconnect(), done()));
        mo.observe(badge, { attributes: true });
        (document.querySelector('[data-testid="call-stop-answer"]') as HTMLButtonElement).click();
        if (badge.getAttribute("data-phase") === "listening") {
          mo.disconnect();
          done();
        }
      }),
  );
}

async function checkButton(p: Page, locale: string) {
  const stop = p.locator('[data-testid="call-stop-answer"]');
  await expect(stop).toBeVisible();
  await expect(stop).toHaveText(LABEL[locale]);
  const b = (await stop.boundingBox())!;
  const end = (await p.locator('[data-testid="call-end"]').boundingBox())!;
  expect(b.height).toBeGreaterThanOrEqual(44);
  expect(b.width).toBeGreaterThanOrEqual(44);
  // ไม่ทับปุ่มวางสาย
  const overlap = b.x < end.x + end.width && end.x < b.x + b.width && b.y < end.y + end.height && end.y < b.y + b.height;
  expect(overlap).toBe(false);
  expect(await stop.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
}

for (const width of [360, 412]) {
  test(`${width}: กดหยุดตอนพูด → เสียงหยุด < 150ms + "กำลังฟัง" ทันที → ฟังต่อ`, async () => {
    const { ctx, page } = await open("th", width, "สวัสดีครับ");
    await expect(page.locator('[data-testid="call-stop-answer"]')).toHaveCount(0); // ตอนฟัง = ไม่มีปุ่ม
    await expect(phase(page)).toHaveAttribute("data-phase", "speaking", { timeout: 20_000 });
    await checkButton(page, "th");
    await page.screenshot({ path: `${SHOTS}/speaking-${width}.png` });
    const t = await clickAndTime(page);
    expect(t.cancel).toBeGreaterThanOrEqual(0);
    expect(t.cancel).toBeLessThan(150);
    expect(t.label).toBeLessThan(150);
    await expect(page.locator('[data-testid="call-stop-answer"]')).toHaveCount(0);
    await expect(page.locator('.asst-call .robot[data-eye="listen"]')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/after-stop-${width}.png` });
    // ไมค์ฟังต่อจริง: รอบถัดไปถอดเสียงอีกครั้ง
    await page.waitForRequest((r) => r.url().includes("/voice/transcribe"), { timeout: 10_000 });
    await page.locator('[data-testid="call-end"]').click();
    await ctx.close();
  });
}

test("กดหยุดตอนคิด → ยกเลิกคำขอ AI · คำตอบครึ่งเดียวไม่บันทึก", async () => {
  const { ctx, page } = await open("th", 360, "เล่ายาว ๆ หน่อย");
  const aborted = page.waitForEvent("requestfailed", { predicate: (r) => r.url().includes("/chat/api/support/ask"), timeout: 20_000 });
  await expect(phase(page)).toHaveAttribute("data-phase", "thinking", { timeout: 20_000 });
  await expect(page.locator(".support-msg.streaming")).toBeVisible({ timeout: 10_000 }); // กำลังสตรีมคำตอบยาว
  await checkButton(page, "th");
  await page.screenshot({ path: `${SHOTS}/thinking-360.png` });
  await page.locator('[data-testid="call-stop-answer"]').click();
  await expect(phase(page)).toHaveAttribute("data-phase", "listening");
  await aborted;
  await page.locator('[data-testid="call-end"]').click(); // วางสาย = ยกเลิกรอบถัดไปด้วย
  await page.waitForTimeout(3500); // นานกว่าคำตอบยาวจำลอง (~3 วิ) → ถ้าเซิร์ฟเวอร์ไม่หยุดจริงจะเห็นคำตอบถูกบันทึก
  await page.reload();
  await page.waitForSelector('[data-testid="asst-call"]');
  await expect(page.locator('.support-msg[data-role="user"]', { hasText: "เล่ายาว" }).first()).toBeVisible();
  await expect(page.locator('.support-msg[data-role="ai"]', { hasText: "เรื่องนี้ยาวมาก" })).toHaveCount(0);
  await ctx.close();
});

test("6 ภาษา: ปุ่มหยุดตอบ ■ + ข้อความ ≥ 44px ไม่ล้น ไม่ทับวางสาย", async () => {
  for (const locale of Object.keys(LABEL)) {
    const { ctx, page } = await open(locale, 360, "สวัสดีครับ");
    await expect(phase(page)).toHaveAttribute("data-phase", "speaking", { timeout: 20_000 });
    await checkButton(page, locale);
    await expect(page.locator('[data-testid="call-stop-answer"] .asst-call-stop-ico')).toBeVisible();
    await page.locator('[data-testid="call-end"]').click();
    await ctx.close();
  }
});
