/**
 * #esport-voice-msg — อัดจริงด้วยไมค์จำลอง (Chromium) · ส่ง → อีกฝั่งเห็นทันทีและเล่นได้ · ยกเลิก/ล็อก/หมดเวลา/สั้นเกิน
 * + เล่นคลิปทุกชนิด (Opus/WebM · Opus/Ogg · AAC/MP4) ในทุกเบราว์เซอร์ที่บอกว่าเล่นได้ (ตาราง codec พิมพ์ลง log)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/voice";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; callDm: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

let fakeMic: Browser | null = null;
test.afterAll(async () => fakeMic?.close());

async function open(b: Browser, who: "nok" | "ton" | "mint", path: string, opts: { locale?: string; explained?: boolean; maxMs?: number } = {}) {
  // Firefox ไม่รู้จักสิทธิ์ชื่อ microphone (ไมค์จำลองใช้เฉพาะ Chromium อยู่แล้ว)
  const mic = b.browserType().name() === "chromium" ? ["microphone"] : [];
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: mic });
  await ctx.addCookies([{ name: "lang", value: opts.locale ?? "th", url: BASE }]);
  await ctx.addInitScript(
    ({ explained, maxMs }) => {
      try {
        if (explained) localStorage.setItem("mic-explained", "1");
      } catch {
        // ไม่มี storage
      }
      if (maxMs) (window as unknown as { __voiceMaxMs: number }).__voiceMaxMs = maxMs;
    },
    { explained: opts.explained !== false, maxMs: opts.maxMs ?? 0 },
  );
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
async function inRoom(p: Page) {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
}
async function hold(p: Page, ms: number, move?: { dx: number; dy: number }) {
  const mic = p.locator(".mic-btn");
  const box = (await mic.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  if (move) await p.mouse.move(x + move.dx, y + move.dy, { steps: 8 });
  await p.mouse.up();
}
const bubbles = (p: Page) => p.locator(".msg.mine .voice-bubble").count();

test.describe("อัด/ส่ง (Chromium + ไมค์จำลอง)", () => {
  test.beforeAll(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
    fakeMic = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  });

  test("กดค้างอัด → ปล่อยส่ง → อีกฝั่งเห็นในรายการแชททันที ('🎤 0:0x') และเล่นได้", async () => {
    const reader = await open(fakeMic!, "ton", "/home");
    await reader.page.waitForTimeout(1500); // realtime ต่อแล้ว
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    await expect(s.page.locator(".mic-btn")).toBeVisible(); // ช่องว่าง = ปุ่มไมค์แทนปุ่มส่ง
    const before = await bubbles(s.page);
    await hold(s.page, 1800);
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await expect(reader.page.locator(".chatrow:not(.pinned-ai)").first()).toContainText("🎤 0:0", { timeout: 3000 });
    await s.page.screenshot({ path: `${SHOTS}/sent-384.png` });
    // อีกฝั่งเปิดห้องแล้วเล่น
    await reader.page.goto(`${BASE}${roomPath(data().dm)}`);
    await inRoom(reader.page);
    const b = reader.page.locator(".msg:not(.mine) .voice-bubble").last();
    await expect(b.locator(".voice-unheard")).toBeVisible();
    await b.getByRole("button", { name: "เล่น" }).click();
    await expect(b.getByRole("button", { name: "หยุดชั่วคราว" })).toBeVisible({ timeout: 5000 });
    await expect(b.locator(".voice-unheard")).toHaveCount(0);
    // ความเร็ว + ถอดเสียง (AI จำลอง)
    await b.locator(".voice-speed").click();
    await expect(b.locator(".voice-speed")).toHaveText("1.5x");
    await b.getByRole("button", { name: "แสดงข้อความ" }).click();
    await expect(b.locator(".voice-transcript")).toContainText("[stt]");
    await reader.page.screenshot({ path: `${SHOTS}/play-384.png` });
    await s.ctx.close();
    await reader.ctx.close();
  });

  test("เลื่อนซ้าย = ยกเลิก · สั้นกว่า 1 วิ = ไม่ส่ง", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    const before = await bubbles(s.page);
    await hold(s.page, 1500, { dx: -140, dy: 0 });
    await hold(s.page, 300);
    await expect(s.page.locator(".composer p.help")).toContainText("สั้นเกินไป");
    await s.page.waitForTimeout(1500);
    expect(await bubbles(s.page)).toBe(before);
    await s.ctx.close();
  });

  test("เลื่อนขึ้น = ล็อก → หยุด → ฟังก่อนส่ง → ส่ง", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    const before = await bubbles(s.page);
    await hold(s.page, 500, { dx: 0, dy: -120 });
    await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible();
    await s.page.waitForTimeout(1300);
    await s.page.screenshot({ path: `${SHOTS}/locked-384.png` });
    await s.page.getByRole("button", { name: "หยุดอัด (ฟังก่อนส่ง)" }).click();
    await expect(s.page.locator(".voice-panel[data-mode=review] .voice-player")).toBeVisible();
    await s.page.getByRole("button", { name: "ส่งข้อความเสียง" }).click();
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await s.ctx.close();
  });

  test("ครบเวลาสูงสุด = ส่งเอง (ย่น 5 นาทีเหลือ 1.5 วิในเทสต์)", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm), { maxMs: 1500 });
    await inRoom(s.page);
    const before = await bubbles(s.page);
    const mic = s.page.locator(".mic-btn");
    const box = (await mic.boundingBox())!;
    await s.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await s.page.mouse.down();
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await s.page.mouse.up();
    await s.ctx.close();
  });

  for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
    test(`ครั้งแรก: อธิบายก่อนขอสิทธิ์ไมค์ 384px ${locale}`, async () => {
      const s = await open(fakeMic!, "nok", roomPath(data().dm), { locale, explained: false });
      await inRoom(s.page);
      await s.page.locator(".mic-btn").dispatchEvent("pointerdown", { button: 0, pointerId: 1 });
      await expect(s.page.locator(".voice-explain")).toBeVisible();
      expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (locale === "th") await s.page.screenshot({ path: `${SHOTS}/explain-384.png` });
      await s.ctx.close();
    });
  }
});

test("เล่นคลิปได้ทุกชนิดที่เบราว์เซอร์รองรับ (WebM/Ogg Opus · MP4 AAC)", async ({ browser, browserName }) => {
  const s = await open(browser, "ton", roomPath(data().callDm)); // mint = บัญชีใหม่ < 24 ชม. ส่งไฟล์ไม่ได้ (ถูกต้อง)
  await inRoom(s.page);
  const support = await s.page.evaluate(() => {
    const a = document.createElement("audio");
    return { webm: a.canPlayType('audio/webm; codecs="opus"'), ogg: a.canPlayType('audio/ogg; codecs="opus"'), m4a: a.canPlayType('audio/mp4; codecs="mp4a.40.2"') };
  });
  console.log(`[codec] ${browserName}: ${JSON.stringify(support)}`);
  const room = data().callDm;
  for (const ext of ["webm", "ogg", "m4a"] as const) {
    const bytes = [...readFileSync(`e2e/fixtures/voice.${ext}`)];
    const key = await s.page.evaluate(
      async ({ room, bytes }) => {
        const csrf = document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
        const r = await fetch(`/api/files?room=${encodeURIComponent(room)}&voice=1&dur=3000&wave=AQIDBAU`, { method: "POST", headers: { "x-csrf-token": csrf, "Content-Type": "application/octet-stream" }, body: new Uint8Array(bytes) });
        return ((await r.json()) as { key: string }).key;
      },
      { room, bytes },
    );
    expect(key).toContain(`.${ext}`);
    if (!support[ext]) continue; // เครื่องนี้เล่นชนิดนี้ไม่ได้ (เช่น Chromium โอเพนซอร์สไม่มี AAC) — Chrome จริง/Safari เล่นได้
    const played = await s.page.evaluate(async (k) => {
      // ถอดรหัสจริงทั้งคลิป (ไม่พึ่งลำโพงของเครื่องทดสอบ) → ได้ความยาว ~3 วิ = เล่นได้
      const buf = await (await fetch(`/api/files/${k}`)).arrayBuffer();
      try {
        const ctx = new OfflineAudioContext(1, 48_000, 48_000);
        const audio = await ctx.decodeAudioData(buf);
        return audio.duration > 2.5;
      } catch {
        return false;
      }
    }, key);
    expect(played, `${browserName} เล่น ${ext}`).toBe(true);
  }
  await s.ctx.close();
});
