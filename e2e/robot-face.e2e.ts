/**
 * #esport-ai-robot-face · #ixzy-assistant (หัวหุ่น → อิ๊กซี่) — หน้าผู้ช่วยติดบนจอตลอด (แชทพิมพ์ + คุยสด) · ตาเปลี่ยนตามสถานะ · ภาพ 384px ทุกโหมดตา
 */
import { mkdirSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/robot-face";
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

/** บัญชีแยกต่อเทสต์ (เพดาน AI 30 คำถาม/คน/วัน · ส่ง 20 ข้อความ/เทสต์) */
async function open(width: number, height: number, path = "/support", who = "qb") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height }, storageState: `${STATE}/${who}.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __voiceAutoStopMs: number };
    w.__voiceAutoStopMs = 1200;
    const fake = {
      getVoices: () => [{ lang: "th-TH", name: "Thai" }],
      cancel: () => {},
      speak: (u: SpeechSynthesisUtterance) => {
        setTimeout(() => u.onstart?.(new Event("start") as SpeechSynthesisEvent), 10);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 900);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: fake });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (await accept.count()) await accept.click();
  return { ctx, page };
}

/** หัวอยู่ในจอทั้งหมด (บนสุด) และสูงพอเห็นตาชัด */
async function faceOnScreen(page: Page, minH: number) {
  const face = page.locator('[data-testid="support-face"] .ixzy-face');
  await expect(face).toBeVisible();
  const box = (await face.boundingBox())!;
  const vh = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vh);
  expect(box.height).toBeGreaterThanOrEqual(minH);
  return box;
}

for (const [label, w, h, who] of [["384", 384, 830, "ton"], ["desktop", 1280, 900, "nok"]] as const) {
  test(`แชทพิมพ์ ${label}: หัวติดบนจอหลังส่ง 20 ข้อความ + เลื่อนแชท · ไม่มีหัวเล็กซ้ำในฟอง · ตา think → talk → กลับ`, async () => {
    const { ctx, page } = await open(w, h, "/support", who);
    await faceOnScreen(page, 110);
    // ทั้งหน้าไม่ล้นจอ (เดิมเดาความสูง -150px → CI ฟอนต์ต่าง ล้น 3px แล้วหัวเลื่อนตาม)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
    const before = (await page.locator('[data-testid="support-face"] .ixzy-face').boundingBox())!;
    const box = page.locator(".composer textarea");
    let sawThink = false;
    // นับข้อความของผู้ใช้ (บัญชีทดสอบใช้ร่วม: เกินโควตา AI/วัน = ตอบจากคลัง/ส่งแอดมิน ก็ยังต้องเห็นหัวเหมือนเดิม)
    const base = await page.locator('.support-msg[data-role="user"]').count();
    for (let i = 1; i <= 20; i++) {
      await box.fill(`ทดสอบหัวหุ่น ข้อความที่ ${i}`);
      await page.locator(".composer button[type=submit]").click();
      if (!sawThink) sawThink = (await page.locator('[data-testid="support-face"] .robot[data-eye="think"], [data-testid="support-face"] .robot[data-eye="talk"]').count()) > 0;
      await expect(page.locator('.support-msg[data-role="user"]')).toHaveCount(base + i, { timeout: 15_000 });
      await expect(page.locator(".support-msg.streaming, .support-msg.ai[aria-live]")).toHaveCount(0, { timeout: 15_000 });
    }
    expect(sawThink).toBe(true);
    const after = await faceOnScreen(page, 110);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
    expect(Math.abs(after.height - before.height)).toBeLessThan(2);
    // เลื่อนแชทขึ้นบนสุดแล้วลงล่าง → หัวไม่ขยับ
    await page.locator(".support-room .msgs").evaluate((el) => el.scrollTo({ top: 0 }));
    await faceOnScreen(page, 110);
    await page.mouse.wheel(0, 3000);
    await faceOnScreen(page, 110);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator(".support-msg .robot")).toHaveCount(0);
    // สีหน้าจากแท็กค้างแล้วกลับเป็นกะพริบ
    await expect(page.locator('[data-testid="support-face"] .robot[data-eye="blink"]')).toBeVisible({ timeout: 8000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.screenshot({ path: `${SHOTS}/chat-20msgs-${label}.png` });
    await ctx.close();
  });
}

// #ai-composer-same: คุยสดอยู่ที่ปุ่มคุยหัวห้อง (หน้าโทร) อย่างเดียว — ช่องพิมพ์ไม่มีโหมดคุยสดแล้ว
test("คุยสด 384 (ปุ่มหัวห้อง): หัวหุ่นในหน้าโทรเต็มจอ · ตา listen → think → talk ตามสถานะ", async () => {
  const { ctx, page } = await open(384, 830);
  // #robot-face-think-race: AI จำลองตอบเร็ว → ตา think อยู่แค่ ~20–60 ms ต่อรอบ · toBeVisible วนเช็คห่างสุด 1 วิ เลยพลาดบางรอบ
  // → จดทุกครั้งที่ตาเปลี่ยน (MutationObserver = สัญญาณจริงจาก DOM) แล้วตรวจลำดับ listen → think → talk จากประวัติ
  await page.evaluate(() => {
    const w = window as unknown as { __eyes: string[] };
    w.__eyes = [];
    new MutationObserver(() => {
      const e = document.querySelector('[data-testid="asst-call-screen"] .robot')?.getAttribute("data-eye");
      if (e && w.__eyes.at(-1) !== e) w.__eyes.push(e);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-eye"] });
  });
  const eyes = () => page.evaluate(() => (window as unknown as { __eyes: string[] }).__eyes.join(" "));
  await page.locator('[data-testid="asst-call"]').click();
  const face = page.locator('[data-testid="asst-call-screen"]');
  await expect(face.locator('.robot[data-eye="listen"]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/voice-listen-384.png` });
  await expect.poll(eyes, { timeout: 15_000 }).toMatch(/\blisten\b.*\bthink\b.*\b(talk|happy|heart)\b/);
  // ภาพตอนพูด: ตา talk อยู่ ~1 วิ ต่อรอบ → รอทุกเฟรม (raf) ไม่ใช่วนเช็คทุก 1 วิ
  await page.waitForFunction(() => document.querySelector('[data-testid="asst-call-screen"] .robot:is([data-eye="talk"], [data-eye="happy"], [data-eye="heart"])'), null, { polling: "raf", timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/voice-talk-384.png` });
  const box = (await face.locator(".ixzy-face").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(830);
  expect(box.height).toBeGreaterThanOrEqual(150);
  // ตัวละครไม่ทับข้อความข้างล่าง (คำบรรยาย/คำที่ได้ยิน)
  const gap = await face.locator(".asst-call-robot").evaluate((e) => (e.nextElementSibling ? e.nextElementSibling.getBoundingClientRect().top : innerHeight) - e.querySelector("svg")!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(-1);
  await page.locator('[data-testid="call-end"]').click();
  await ctx.close();
});

test("ภาพหัวหุ่น 384px ทุกโหมดตา", async () => {
  const { ctx, page } = await open(384, 830, "/support?preview=eyes");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator('[data-testid="face-grid"] figure')).toHaveCount(11);
  await page.locator('[data-testid="face-grid"]').screenshot({ path: `${SHOTS}/faces-384.png` });
  for (const m of ["sleep", "blink", "listen", "think", "talk", "happy", "heart", "think_slow", "sorry", "surprised", "confused"]) {
    await page.locator(`[data-face="${m}"]`).screenshot({ path: `${SHOTS}/face-${m}.png` });
  }
  // ตัวที่ผู้ใช้เห็นจริง = อิ๊กซี่ ครบ 11 โหมด (ตัวเต็ม + ครอปหน้า)
  await expect(page.locator('[data-testid="ixzy-grid"] figure')).toHaveCount(11);
  await page.locator('[data-testid="ixzy-grid"]').screenshot({ path: `${SHOTS}/ixzy-384.png` });
  await ctx.close();
});
