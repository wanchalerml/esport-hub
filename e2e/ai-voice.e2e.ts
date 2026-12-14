/**
 * #esport-ai-voice — คุยกับแอดมิน AI ด้วยเสียง (Chromium · ไมค์จำลอง · mock ถอดเสียง/AI/TTS)
 * #ai-composer-same: คุยสดย้ายไปปุ่มคุยที่หัวห้องอย่างเดียว (หน้าโทร) · ไมค์ในช่องพิมพ์ = อัดคลิปแบบแชทปกติ
 * - ขอสิทธิ์ไมค์หลังกดเท่านั้น · ฟัง → ถอด → AI → พูด → ฟังต่อ · ตา listen/think/talk · หยุดได้
 * - ไทย = เสียงของเบราว์เซอร์ (speechSynthesis) · อังกฤษ = Workers AI (ไฟล์เสียงจากเซิร์ฟเวอร์)
 */
import { mkdirSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/ai-voice";
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

async function open(locale: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/qb.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __voiceAutoStopMs: number; __gum: number; __spoken: { text: string; lang: string }[] };
    w.__voiceAutoStopMs = 1200; // ไมค์จำลองมีเสียงตลอด → ตัดตามเวลา
    w.__gum = 0;
    w.__spoken = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (w.__gum++, gum(c));
    // เสียงของเบราว์เซอร์จำลอง: จดข้อความ + จังหวะคำ แล้วจบใน 0.6 วิ
    const fake = {
      getVoices: () => [{ lang: "th-TH", name: "Thai" }, { lang: "en-US", name: "English" }],
      cancel: () => {},
      speak: (u: SpeechSynthesisUtterance) => {
        w.__spoken.push({ text: u.text, lang: u.lang });
        setTimeout(() => u.onstart?.(new Event("start") as SpeechSynthesisEvent), 10);
        setTimeout(() => u.onboundary?.(new Event("boundary") as SpeechSynthesisEvent), 150);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 600);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: fake });
  });
  const page = await ctx.newPage();
  if (process.env.VOICE_DEBUG) {
    page.on("console", (m) => console.log("[console]", m.type(), m.text()));
    page.on("response", (r) => r.url().includes("/chat/api/support") && console.log("[resp]", r.status(), r.url()));
  }
  await page.goto(`${BASE}/support`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  await page.waitForSelector('[data-testid="asst-call"]');
  return { ctx, page };
}
const phase = (p: Page) => p.locator('[data-testid="call-phase"]');
const screenOf = (p: Page) => p.locator('[data-testid="asst-call-screen"]');

test("ไมค์ขอสิทธิ์หลังกดเท่านั้น · ฟัง → ถอด → AI → พูด (ไทย = เสียงเบราว์เซอร์) → ฟังต่อ · ตาตามสถานะ · หยุดได้", async () => {
  const { ctx, page } = await open("th");
  expect(await page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(0);
  await page.locator('[data-testid="asst-call"]').click();
  await expect(phase(page)).toHaveAttribute("data-phase", "listening");
  await expect(screenOf(page).locator('.robot[data-eye="listen"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __gum: number }).__gum)).toBe(1);
  await page.screenshot({ path: `${SHOTS}/listening-384.png` });
  await expect(page.locator('.support-msg[data-role="user"]').last()).toContainText("สวัสดีครับ", { timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: { lang: string }[] }).__spoken.length), { timeout: 10_000 }).toBeGreaterThan(0);
  const spoken = await page.evaluate(() => (window as unknown as { __spoken: { text: string; lang: string }[] }).__spoken[0]);
  expect(spoken.lang).toBe("th-TH");
  expect(spoken.text).toContain("สวัสดี");
  // #kool-voice-short: พูดเฉพาะ <say> (ไม่มีแท็ก/ลิงก์) · แชทเก็บ+โชว์ฉบับเต็มโดยไม่มี <say>
  expect(spoken.text).not.toMatch(/<\/?say>|https?:|🔗/);
  await expect(page.locator('.support-msg[data-role="ai"]').last()).not.toContainText("<say>");
  await expect(phase(page)).toHaveAttribute("data-phase", "listening", { timeout: 10_000 }); // ฟังต่อ
  await page.screenshot({ path: `${SHOTS}/answered-384.png` });
  await page.locator('[data-testid="call-end"]').click();
  await expect(screenOf(page)).toHaveCount(0);
  await ctx.close();
});

test("#voice-ai-transcript-preview: โชว์คำที่ได้ยินก่อนส่ง AI · พูดใหม่ = ทิ้ง (ไม่ส่ง) แล้วฟังใหม่ · แตะคำ = ส่งเลย", async () => {
  const { ctx, page } = await open("th");
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 600_000)); // รอผู้ใช้ตัดสิน (ไม่ส่งเองตามเวลา)
  const users = page.locator('.support-msg[data-role="user"]');
  const before = await users.count();
  await page.locator('[data-testid="asst-call"]').click();
  const heard = page.locator('[data-testid="call-heard"]');
  await expect(phase(page)).toHaveAttribute("data-phase", "heard", { timeout: 10_000 });
  await expect(heard).toContainText("สวัสดีครับ");
  await expect(page.locator('[data-testid="call-retry"]')).toBeVisible();
  const rb = (await page.locator('[data-testid="call-retry"]').boundingBox())!;
  expect(rb.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: `${SHOTS}/heard-384.png` });
  // พูดใหม่: ทิ้งคำนี้ → ฟังใหม่ → รอบถัดไปได้ยินอีกครั้ง (สัญญาณจริง) ตอนนั้นต้องยังไม่มีข้อความส่ง AI
  await page.locator('[data-testid="call-retry"]').click();
  await expect(heard).toHaveCount(0);
  await expect(phase(page)).toHaveAttribute("data-phase", "heard", { timeout: 10_000 });
  expect(await users.count()).toBe(before);
  expect(await page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken.length)).toBe(0);
  // แตะคำ = ส่งเลย → AI ตอบ · คำยังโชว์ระหว่างคิด/พูด
  await page.locator('[data-testid="call-heard-send"]').click();
  await expect(users).toHaveCount(before + 1, { timeout: 10_000 });
  await expect(users.last()).toContainText("สวัสดีครับ");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken.length), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.locator('[data-testid="call-end"]').click();
  await expect(screenOf(page)).toHaveCount(0);
  await ctx.close();
});

test("#ai-retry-speak: AI ไม่เข้าใจ (<confused>) → ปุ่มพูดใหม่ใต้คำตอบล่าสุด → เปิดคุยด้วยเสียง (ฟังทันที) · คำตอบปกติไม่มีปุ่ม", async () => {
  const { ctx, page } = await open("th");
  await page.fill(".composer textarea", "งง");
  await page.locator(".composer textarea").press("Enter");
  const ai = page.locator('.support-msg[data-role="ai"]').last();
  await expect(ai).toContainText("ยังไม่เข้าใจ", { timeout: 10_000 });
  const retry = page.getByTestId("ai-retry-speak");
  await expect(retry).toHaveCount(1);
  await expect(ai.getByTestId("ai-retry-speak")).toBeVisible();
  expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: `${SHOTS}/retry-speak-384.png` });
  await retry.click();
  await expect(phase(page)).toHaveAttribute("data-phase", "listening");
  await page.locator('[data-testid="call-end"]').click();
  await expect(screenOf(page)).toHaveCount(0);
  // คำตอบปกติ = ไม่มีปุ่ม
  await page.fill(".composer textarea", "สวัสดี");
  await page.locator(".composer textarea").press("Enter");
  await expect(page.locator('.support-msg[data-role="ai"]').last()).toContainText("สวัสดี", { timeout: 10_000 });
  await expect(retry).toHaveCount(0);
  await ctx.close();
});

test("อังกฤษ = เสียงจาก Workers AI (ไฟล์จากเซิร์ฟเวอร์) · ตา talk ขยับตามเสียงที่เล่น", async () => {
  const { ctx, page } = await open("en");
  const tts = page.waitForResponse((r) => r.url().includes("/chat/api/support/voice/tts"));
  await page.locator('[data-testid="asst-call"]').click();
  const res = await tts;
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("audio/");
  await expect(phase(page)).toHaveAttribute("data-phase", /speaking|listening/);
  await page.locator('[data-testid="call-end"]').click();
  await ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`ปุ่มคุยด้วยเสียง (หัวห้อง) + ไมค์ช่องพิมพ์ 384px ${locale}`, async () => {
    const { ctx, page } = await open(locale);
    await expect(page.locator('[data-testid="asst-call"]')).toBeVisible();
    await expect(page.locator(".composer .mic-btn")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/composer-${locale}-384.png` });
    await ctx.close();
  });
}
