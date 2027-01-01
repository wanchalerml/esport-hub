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

async function open(locale: string, opts: { bargeAt?: number; speakMs?: number } = {}) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/qb.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(({ bargeAt, speakMs }) => {
    const w = window as unknown as { __voiceAutoStopMs: number; __gum: number; __spoken: { text: string; lang: string }[]; __voiceBarge?: boolean; __voiceBargeAt?: number };
    // ไมค์จำลองมีเสียงตลอด → ปิดการฟังแทรกในเทสต์ทั่วไป · เทสต์พูดแทรกเปิด + จำลองเวลาที่ผู้ใช้พูดแทรก
    if (bargeAt === undefined) w.__voiceBarge = false;
    else w.__voiceBargeAt = bargeAt;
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
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), speakMs ?? 600);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: fake });
  }, { bargeAt: opts.bargeAt, speakMs: opts.speakMs });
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

/** ตอบคำถามถอดเสียงตามลำดับ (mock ถอดเสียงคืน "สวัสดีครับ" เสมอ) */
async function scriptTranscripts(page: Page, texts: string[]) {
  let n = 0;
  await page.route("**/api/support/voice/transcribe**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ text: texts[Math.min(n++, texts.length - 1)] }) }));
}
const spokenOf = (p: Page) => p.evaluate(() => (window as unknown as { __spoken: { text: string }[] }).__spoken.map((s) => s.text));

test("#kool-voice-short D+H: พูดแต่ <say> สั้น · การ์ดคำตอบเต็ม (เลื่อนได้ ไม่ล้น 360/1280/ตัวอักษร 200%) · พูด \"ขอรายละเอียด\" = อ่านเต็มโดยไม่ส่ง AI · ปุ่มอ่านเต็ม · สลับโหมด", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["ช่วยตอบ slow answer หน่อย", "ขอรายละเอียด"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const users = page.locator('.support-msg[data-role="user"]');
  const before = await users.count();
  await page.locator('[data-testid="asst-call"]').click();
  const card = page.locator('[data-testid="call-full"]');
  await expect(card).toContainText("ข้อมูลเพิ่มเติมจำลอง", { timeout: 15_000 });
  await expect.poll(async () => (await spokenOf(page)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const first = (await spokenOf(page))[0];
  expect(first.length).toBeLessThanOrEqual(120); // พูดเฉพาะใจความ ไม่ใช่ทั้งก้อน
  expect(first).not.toContain("ข้อมูลเพิ่มเติม");
  await expect.poll(() => card.evaluate((el) => (el.textContent ?? "").length), { timeout: 40_000 }).toBeGreaterThan(3000); // รอสตรีมจบ (คำตอบยาว)
  await expect.poll(() => card.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true); // ยาวพอจนต้องเลื่อน
  // การ์ดเลื่อนได้ + ไม่ล้นจอ ที่ 384 → 360 → 1280 และตัวอักษร 200%
  for (const [w, h, fs, shot] of [[384, 830, 100, "full-384"], [360, 740, 200, "full-360-200"], [1280, 800, 100, "full-1280"], [1280, 800, 200, "full-1280-200"]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.addStyleTag({ content: `html{font-size:${fs}% !important}` });
    const m = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="call-full"]') as HTMLElement;
      const r = el.getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth - document.documentElement.clientWidth, right: r.right, left: r.left, bottom: r.bottom, vw: innerWidth, vh: innerHeight, scrolls: el.scrollHeight > el.clientHeight, sh: el.scrollHeight, ch: el.clientHeight, len: el.textContent!.length };
    });
    expect(m.sw, `${shot} แนวนอนล้น`).toBeLessThanOrEqual(1);
    expect(m.left).toBeGreaterThanOrEqual(-1);
    expect(m.right).toBeLessThanOrEqual(m.vw + 1);
    expect(m.bottom).toBeLessThanOrEqual(m.vh + 1);
    expect(m.scrolls, `${shot} ยาวพอต้องเลื่อนได้ ${JSON.stringify(m)}`).toBe(true);
    await page.screenshot({ path: `${SHOTS}/${shot}.png` });
  }
  await page.setViewportSize({ width: 384, height: 830 });
  // "ขอรายละเอียด" → ไม่ส่ง AI (ไม่มีข้อความผู้ใช้ใหม่) แต่พูดชุดเต็มทีละท่อน
  await expect.poll(async () => (await spokenOf(page)).some((t) => t.includes("ข้อมูลเพิ่มเติม")), { timeout: 30_000 }).toBe(true);
  expect(await users.count()).toBe(before + 1);
  expect((await spokenOf(page)).join(" ")).not.toMatch(/https?:|🔗/);
  // โหมดพูด: สลับเป็น "เต็ม" แล้วจำไว้ที่ผู้ช่วย (D1)
  await page.locator('[data-testid="call-mode-full"]').click();
  await expect(page.locator('[data-testid="call-mode-full"]')).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.speak)).toBe("full");
  await page.locator('[data-testid="call-mode-short"]').click();
  await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.speak)).toBe("short");
  await expect(page.locator('[data-testid="call-read-full"]')).toBeVisible();
  await page.locator('[data-testid="call-end"]').click();
  await ctx.close();
});

test("#kool-voice-short F: พูดแทรกระหว่าง AI ตอบ → หยุดเสียง + ตัดสตรีม · ไม่เก็บคำตอบที่ถูกตัด · คำถามเดิมคงไว้ · ฟังคำใหม่ตามปกติ", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th", { bargeAt: 900 });
  await scriptTranscripts(page, ["ช่วยตอบ slow answer หน่อย", "สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const ai = page.locator('.support-msg[data-role="ai"]');
  const users = page.locator('.support-msg[data-role="user"]');
  const aiBefore = await ai.count();
  const usersBefore = await users.count();
  // บัญชีทดสอบใช้ร่วมกันทุกเทสต์: เทสต์ก่อนหน้าอาจเก็บคำตอบยาวไว้แล้ว → เทียบจำนวนก่อน/หลัง
  const leakedBefore = await page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" }).count();
  const occ = (t: string) => t.split("ข้อมูลเพิ่มเติมจำลอง").length - 1;
  const apiBefore = occ(JSON.stringify(await (await page.request.get(`${BASE}/chat/api/support`)).json()));
  await page.locator('[data-testid="asst-call"]').click();
  // คำถามแรกถูกส่ง → แทรกที่ ~0.9 วิ → คำถามใหม่ ("สวัสดีครับ") ถูกถอดและตอบ
  await expect(users).toHaveCount(usersBefore + 2, { timeout: 30_000 });
  await expect(ai.last()).toContainText("สวัสดี", { timeout: 30_000 });
  // ไม่มีข้อความ AI ที่เป็นคำตอบยาวที่ถูกตัด ทั้งในแชทและหลังโหลดใหม่ (ไม่ถูกบันทึก)
  await expect(ai).toHaveCount(aiBefore + 1);
  const leaked = page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" });
  const dump = async () => JSON.stringify(await page.locator(".support-msg").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-role")}:${(e.textContent ?? "").slice(0, 30)}:${e.className}`)));
  await expect(leaked, await dump()).toHaveCount(leakedBefore);
  await page.reload();
  expect(await page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" }).count()).toBe(leakedBefore);
  const res = await page.request.get(`${BASE}/chat/api/support`);
  const j = (await res.json()) as { messages: { role: string; content: string }[] };
  const txt = j.messages.map((m) => m.content).join("\n");
  expect(txt).toContain("ช่วยตอบ slow answer หน่อย"); // คำถามเดิมคงไว้
  expect(occ(txt)).toBe(apiBefore); // คำตอบที่ถูกตัดไม่ถูกบันทึก
  await ctx.close();
});

test("#kool-voice-short F: ปุ่มหยุด ตัดเสียงและสตรีมได้เสมอ (สำรองเมื่อไมค์จับแทรกไม่ได้)", async () => {
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["ช่วยตอบ slow answer หน่อย", "สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const leakedBefore = await page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" }).count();
  await page.locator('[data-testid="asst-call"]').click();
  const stop = page.locator('[data-testid="call-stop-speak"]');
  await expect(stop).toBeVisible({ timeout: 15_000 });
  expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await stop.click();
  await expect(page.locator('[data-testid="call-phase"]')).toHaveAttribute("data-phase", /listening|transcribing|heard|thinking|speaking/);
  await expect(page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" })).toHaveCount(leakedBefore, { timeout: 20_000 });
  await ctx.close();
});

const FILLERS_TH = ["ขอเช็กข้อมูลแป๊บนะคับ", "รอสักครู่นะคับ ผมกำลังค้นข้อมูลให้", "เดี๋ยวผมหาข้อมูลให้ดูนะคับ"];
test("#kool-voice-short I: ค้นเว็บ = พูดประโยคคั่น 1 ครั้ง (เสียงเบราว์เซอร์) ก่อนคำตอบ · คำถามที่ไม่ค้น = ไม่พูดคั่น", async () => {
  test.setTimeout(90_000);
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["อากาศกรุงเทพวันนี้เป็นไง", "สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  await page.locator('[data-testid="asst-call"]').click();
  await expect.poll(async () => (await spokenOf(page)).some((t) => t.includes("กรุงเทพ")), { timeout: 30_000 }).toBe(true);
  const s = await spokenOf(page);
  expect(FILLERS_TH).toContain(s[0]); // ประโยคคั่นมาก่อนคำตอบ
  expect(s.findIndex((t) => t.includes("กรุงเทพ"))).toBeGreaterThan(0);
  await expect(screenOf(page)).toHaveAttribute("data-filler", s[0]);
  // คำถามถัดไป ("สวัสดีครับ" ไม่ค้นเว็บ) → ไม่มีประโยคคั่นเพิ่ม · ทั้งสายมีประโยคคั่นครั้งเดียว
  await expect.poll(async () => (await spokenOf(page)).some((t) => t.includes("สวัสดี")), { timeout: 30_000 }).toBe(true);
  expect((await spokenOf(page)).filter((t) => FILLERS_TH.includes(t))).toHaveLength(1);
  await expect(screenOf(page)).not.toHaveAttribute("data-filler", /.+/);
  await ctx.close();
});

/** WAV โทน 440 Hz ยาว sec วินาที (แทนไฟล์คลิปที่ยังไม่มี) */
function tone(sec: number): Buffer {
  const n = Math.round(8000 * sec);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin((i * 2 * Math.PI * 440) / 8000)), 44 + i * 2);
  return b;
}
for (const how of ["เล่นคลิป", "คลิปเสีย", "กดหยุด"] as const)
  test(`#ixzy-voice คลิปสำเร็จรูป: ${how}`, async () => {
    test.setTimeout(60_000);
    const { ctx, page } = await open("th");
    let hits = 0;
    await page.route("**/ai/voice/th/*.mp3", (r) => (hits++, how === "คลิปเสีย" ? r.abort() : r.fulfill({ contentType: "audio/wav", body: tone(how === "กดหยุด" ? 20 : 1) })));
    await scriptTranscripts(page, ["อากาศกรุงเทพวันนี้เป็นไง"]);
    await page.evaluate(() => Object.assign(window, { __voiceHeardMs: 200, __voiceClips: ["filler1", "filler2", "filler3"] }));
    await page.locator('[data-testid="asst-call"]').click();
    await expect(screenOf(page)).toHaveAttribute("data-filler", /.+/, { timeout: 30_000 });
    expect(hits).toBe(1);
    const filler = (await screenOf(page).getAttribute("data-filler"))!;
    if (how === "กดหยุด") {
      // ปากขยับตามระดับเสียงของคลิป แล้วกดหยุด = ตัดคลิป 20 วิทันที กลับไปฟัง
      await expect.poll(() => page.locator(".asst-call .ix-talk-live").count()).toBe(1);
      await page.getByTestId("call-stop-speak").click();
      await expect(phase(page)).toHaveAttribute("data-phase", /listening/, { timeout: 8000 });
      expect(await spokenOf(page)).toEqual([]);
    } else {
      await expect.poll(async () => (await spokenOf(page)).some((t) => t.includes("กรุงเทพ")), { timeout: 30_000 }).toBe(true);
      expect((await spokenOf(page)).includes(filler), "คลิปเสีย = เสียงเบราว์เซอร์พูดแทน").toBe(how === "คลิปเสีย");
    }
    await ctx.close();
  });

test("#ixzy-voice ไฟล์ MeloTTS (อังกฤษ): เร่ง 1.15 ไม่รักษาความสูงเสียง · เลือกเสียงปกติ = ไฟล์เดิม", async () => {
  test.setTimeout(60_000);
  for (const style of ["cartoon", "normal"]) {
    const { ctx, page } = await open("en");
    await page.evaluate((v) => {
      localStorage.setItem("aaiixz-ixzy-voice", v);
      const w = window as unknown as { __rates: [number, boolean][]; __voiceHeardMs: number };
      w.__rates = [];
      w.__voiceHeardMs = 200;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this.src.startsWith("blob:")) w.__rates.push([this.playbackRate, this.preservesPitch]);
        return play.call(this);
      };
    }, style);
    await scriptTranscripts(page, ["hello there"]);
    await page.locator('[data-testid="asst-call"]').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __rates: unknown[] }).__rates[0]), { timeout: 20_000 }).toEqual(style === "cartoon" ? [1.15, false] : [1, true]);
    await ctx.close();
  }
});

async function center(loc: ReturnType<Page["locator"]>) {
  const b = (await loc.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}
test("#kool-voice-short J: กดค้างแล้วพูด — ไม่ฟังเอง · กดสั้น/เลื่อนออก = ไม่ส่ง · ปล่อย = ส่ง · Space ได้ · จำค่าต่อผู้ใช้ · ปุ่ม ≥ 48px ไม่ล้น 360/1280/200%", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const users = page.locator('.support-msg[data-role="user"]');
  try {
    await page.locator('[data-testid="asst-call"]').click();
    await expect(screenOf(page)).toBeVisible();
    await page.locator('[data-testid="call-input-ptt"]').click(); // เปิดโหมดกดค้าง (ปิดฟังอัตโนมัติ)
    await expect(phase(page)).toHaveAttribute("data-phase", "ptt", { timeout: 15_000 });
    await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.input)).toBe("ptt");
    const btn = page.locator('[data-testid="call-ptt"]');
    await expect(btn).toBeVisible();
    const sz = (await btn.boundingBox())!;
    expect(sz.height).toBeGreaterThanOrEqual(48);
    expect(sz.width).toBeGreaterThanOrEqual(48);
    const base = await users.count();
    // ไมค์จำลองมีเสียงตลอด: ถ้ายังฟังเองต้องส่งไปแล้ว → รอ 3 วิแล้วต้องไม่มีข้อความใหม่
    await page.waitForTimeout(3000);
    expect(await users.count()).toBe(base);
    await page.screenshot({ path: `${SHOTS}/ptt-idle-384.png` });
    // กดสั้น (< 300 ms) = ไม่ส่ง + บอกใบ้
    const { x, y } = await center(btn);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.locator('[data-testid="call-ptt-hint"]')).toContainText("กดสั้นเกินไป");
    await page.waitForTimeout(1500);
    expect(await users.count()).toBe(base);
    // กดค้าง → ฟัง · เลื่อนนิ้วออกนอกปุ่ม = ยกเลิก (ไม่ส่ง)
    await page.mouse.down();
    await expect(phase(page)).toHaveAttribute("data-phase", "listening");
    await expect(btn).toHaveAttribute("data-holding", "true");
    await page.screenshot({ path: `${SHOTS}/ptt-hold-384.png` });
    await page.waitForTimeout(600);
    await page.mouse.move(x, y - 300);
    await expect(btn).toHaveAttribute("data-outside", "true");
    await page.mouse.up();
    await page.waitForTimeout(2000);
    expect(await users.count()).toBe(base);
    await expect(phase(page)).toHaveAttribute("data-phase", "ptt");
    // กดค้าง 600 ms แล้วปล่อยในปุ่ม = ส่งถอดเสียง → AI
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(users).toHaveCount(base + 1, { timeout: 20_000 });
    await expect(page.locator('.support-msg[data-role="ai"]').last()).toContainText("สวัสดี", { timeout: 20_000 });
    await expect(phase(page)).toHaveAttribute("data-phase", "ptt", { timeout: 15_000 });
    // ปุ่ม Space (โฟกัสที่ปุ่ม)
    await btn.focus();
    await page.keyboard.down(" ");
    await page.waitForTimeout(600);
    await expect(btn).toHaveAttribute("data-holding", "true");
    await page.keyboard.up(" ");
    await expect(users).toHaveCount(base + 2, { timeout: 20_000 });
    await expect(phase(page)).toHaveAttribute("data-phase", "ptt", { timeout: 15_000 });
    // จอ 360 + 1280 + ตัวอักษร 200%: ปุ่มไม่ล้น กดถึงได้
    for (const [w, h, fs, shot] of [[360, 740, 200, "ptt-360-200"], [1280, 800, 100, "ptt-1280"], [1280, 800, 200, "ptt-1280-200"]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.addStyleTag({ content: `html{font-size:${fs}% !important}` });
      await btn.scrollIntoViewIfNeeded();
      const m = await page.evaluate(() => {
        const r = (document.querySelector('[data-testid="call-ptt"]') as HTMLElement).getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth - document.documentElement.clientWidth, l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, h: r.height };
      });
      expect(m.sw, `${shot} แนวนอนล้น`).toBeLessThanOrEqual(1);
      expect(m.l).toBeGreaterThanOrEqual(-1);
      expect(m.r).toBeLessThanOrEqual(m.vw + 1);
      expect(m.t, shot).toBeGreaterThanOrEqual(-1);
      expect(m.b, shot).toBeLessThanOrEqual(m.vh + 1);
      expect(m.h).toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: `${SHOTS}/${shot}.png` });
    }
    await page.setViewportSize({ width: 384, height: 830 });
  } finally {
    // บัญชีทดสอบใช้ร่วมกัน: คืนค่าเริ่ม (ฟังอัตโนมัติ) ให้เทสต์อื่น
    await page.locator('[data-testid="call-input-auto"]').click({ timeout: 3000 }).catch(() => {});
  }
  await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.input)).toBe("auto");
  await ctx.close();
});

test("#kool-voice-short J: กดค้างระหว่าง AI ตอบ = หยุดทันที (ตัดสตรีม ไม่บันทึกคำตอบที่ถูกตัด) แล้วรับคำถามใหม่ที่ปล่อย", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["ช่วยตอบ slow answer หน่อย", "สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const users = page.locator('.support-msg[data-role="user"]');
  const leakedBefore = await page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" }).count();
  try {
    await page.locator('[data-testid="asst-call"]').click();
    await page.locator('[data-testid="call-input-ptt"]').click();
    await expect(phase(page)).toHaveAttribute("data-phase", "ptt", { timeout: 15_000 });
    const base = await users.count();
    const btn = page.locator('[data-testid="call-ptt"]');
    const { x, y } = await center(btn);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(users).toHaveCount(base + 1, { timeout: 20_000 });
    await expect(page.locator('[data-testid="call-stop-speak"]')).toBeVisible({ timeout: 15_000 }); // AI กำลังคิด/พูด (คำตอบยาวกำลังสตรีม)
    await page.mouse.down(); // กดค้าง = หยุด AI ทันที
    await expect(phase(page)).toHaveAttribute("data-phase", "listening");
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(users).toHaveCount(base + 2, { timeout: 30_000 });
    await expect(page.locator('.support-msg[data-role="ai"]').last()).toContainText("สวัสดี", { timeout: 30_000 });
    await expect(page.locator(".support-msg", { hasText: "ข้อมูลเพิ่มเติมจำลอง" })).toHaveCount(leakedBefore); // คำตอบที่ถูกตัดไม่ถูกเก็บ
  } finally {
    await page.locator('[data-testid="call-input-auto"]').click({ timeout: 3000 }).catch(() => {});
  }
  await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.input)).toBe("auto");
  await ctx.close();
});

// ───────── #kool-voice-short2 ─────────
test("#kool-voice-short2 1: คำตอบชนเพดาน token (max_tokens) = ต่อท้ายแชท + พูดว่า \"ยังมีต่อ\"", async () => {
  test.setTimeout(90_000);
  const { ctx, page } = await open("th");
  await scriptTranscripts(page, ["ช่วยตอบยาวมาก ๆ หน่อย", "สวัสดีครับ"]);
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const cutMsgs = page.locator(".support-msg", { hasText: "ยังมีต่อ" });
  const before = await cutMsgs.count();
  await page.locator('[data-testid="asst-call"]').click();
  await expect(cutMsgs).toHaveCount(before + 1, { timeout: 30_000 });
  await expect.poll(async () => (await spokenOf(page)).some((t) => t.includes("ยังมีต่อ")), { timeout: 30_000 }).toBe(true);
  await ctx.close();
});

test("#kool-voice-short2 1: พูดแทรก = ตัดหัวคลิป (ส่งเป็น WAV ที่ตัดแล้ว) แล้วถอดเสียงสำเร็จ", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th", { bargeAt: 2400 });
  const reqs: { ct: string; dur: number }[] = [];
  const texts = ["ช่วยตอบ slow answer หน่อย", "สวัสดีครับ"];
  await page.route("**/api/support/voice/transcribe**", (r) => {
    const q = r.request();
    reqs.push({ ct: q.headers()["content-type"] ?? "", dur: Number(new URL(q.url()).searchParams.get("dur")) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ text: texts[Math.min(reqs.length - 1, texts.length - 1)] }) });
  });
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const users = page.locator('.support-msg[data-role="user"]');
  const before = await users.count();
  await page.locator('[data-testid="asst-call"]').click();
  await expect(users).toHaveCount(before + 2, { timeout: 60_000 });
  await expect(page.locator('.support-msg[data-role="ai"]').last()).toContainText("สวัสดี", { timeout: 30_000 });
  expect(reqs[0].ct).not.toContain("wav"); // คลิปปกติ = เสียงจากไมค์ตามเดิม
  expect(reqs[1].ct).toContain("audio/wav"); // คลิปพูดแทรกที่เริ่มอัดตั้งแต่ AI ยังพูด = ตัดหัวแล้ว
  expect(reqs[1].dur).toBeGreaterThan(0);
  await ctx.close();
});

test("#kool-voice-short2 2: คำบรรยายสดใต้หุ่น (ข้อความที่พูด) อ่านได้ที่ 384/360@200%/1280 · ปิดได้ในตั้งค่า (จำต่อผู้ใช้)", async () => {
  test.setTimeout(120_000);
  const { ctx, page } = await open("th", { speakMs: 9000 });
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  const settings = await ctx.newPage();
  try {
    await page.locator('[data-testid="asst-call"]').click();
    const cap = page.locator('[data-testid="call-caption"]');
    await expect(cap).toBeVisible({ timeout: 20_000 });
    const spoken = (await spokenOf(page))[0];
    await expect(cap).toHaveText(spoken); // ข้อความเดียวกับที่พูด (ไม่เรียก AI เพิ่ม)
    for (const [w, h, fs, shot] of [[384, 830, 100, "caption-384"], [360, 740, 200, "caption-360-200"], [1280, 800, 100, "caption-1280"]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.addStyleTag({ content: `html{font-size:${fs}% !important}` });
      const m = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="call-caption"]') as HTMLElement | null;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth - document.documentElement.clientWidth, l: r.left, r: r.right, vw: innerWidth, px: parseFloat(getComputedStyle(el).fontSize) };
      });
      expect(m, `${shot}: caption หายระหว่างวัด`).not.toBeNull();
      expect(m!.sw, `${shot} แนวนอนล้น`).toBeLessThanOrEqual(1);
      expect(m!.l).toBeGreaterThanOrEqual(-1);
      expect(m!.r).toBeLessThanOrEqual(m!.vw + 1);
      expect(m!.px, shot).toBeGreaterThanOrEqual(18); // ตัวใหญ่พอ (≥ 18px ที่ 100%)
      await page.screenshot({ path: `${SHOTS}/${shot}.png` });
    }
    await page.setViewportSize({ width: 384, height: 830 });
    // ปิดในตั้งค่า → จำต่อผู้ใช้ → สายถัดไปไม่มีคำบรรยาย
    await settings.goto(`${BASE}/settings/assistant`);
    await settings.locator('[data-testid="caption-toggle"]').click(); // ช่องควบคุมโดย state → เปลี่ยนหลังเซิร์ฟเวอร์ตอบ
    await expect(settings.locator('[data-testid="caption-toggle"]')).not.toBeChecked();
    await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.caption)).toBe(false);
    await page.locator('[data-testid="call-end"]').click();
    const second = await open("th", { speakMs: 3000 });
    await second.page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
    await second.page.locator('[data-testid="asst-call"]').click();
    await expect.poll(async () => (await spokenOf(second.page)).length, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(second.page.locator('[data-testid="asst-call-screen"]')).toBeVisible();
    await expect(second.page.locator('[data-testid="call-caption"]')).toHaveCount(0);
    await second.ctx.close();
  } finally {
    await settings.goto(`${BASE}/settings/assistant`).catch(() => {});
    const tg = settings.locator('[data-testid="caption-toggle"]');
    if (!(await tg.isChecked().catch(() => true))) await tg.click().catch(() => {});
    await expect.poll(async () => (await page.request.get(`${BASE}/chat/api/assistant`)).json().then((j) => j.caption)).toBe(true);
  }
  await ctx.close();
});

test("#kool-voice-short2 3: สอบเทียบเสียงสะท้อนทำงานในเบราว์เซอร์ (วัดตอน AI พูดครบ ~2 วิ แล้วสรุปเป็น default/raised/off) · ไม่ส่งเสียงขึ้นเซิร์ฟเวอร์", async () => {
  test.setTimeout(90_000);
  const { ctx, page } = await open("th", { bargeAt: 600_000, speakMs: 3500 });
  const posts: string[] = [];
  page.on("request", (r) => r.method() === "POST" && posts.push(new URL(r.url()).pathname));
  await page.evaluate(() => ((window as unknown as { __voiceHeardMs: number }).__voiceHeardMs = 200));
  await page.locator('[data-testid="asst-call"]').click();
  await expect(page.locator('[data-testid="asst-call-screen"]')).toHaveAttribute("data-echo", "pending");
  await expect(page.locator('[data-testid="asst-call-screen"]')).toHaveAttribute("data-echo", /^(default|raised|off)$/, { timeout: 40_000 });
  // เสียงที่ส่งออกไปมีแต่คลิปถอดเสียงของผู้ใช้ตามปกติ — ไม่มีเส้นทางส่งค่าสอบเทียบ/เสียงสะท้อนเลย
  expect(posts.filter((p) => /echo|calib/i.test(p))).toEqual([]);
  await ctx.close();
});
