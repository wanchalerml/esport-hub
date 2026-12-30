/**
 * #ios-call-sound (issue #233): iPhone กลับจากพื้นหลัง — เสียงเรียกเข้าดังต่อ · ไมค์ที่ถูกตัดเปิดใหม่เองในสายเดิม · กู้ไม่ได้ = ปุ่มเดียว
 * สายจริงคู่ is1 → is2 บน Chromium (ไมค์จำลอง) ปลอมเป็น iPhone · เสียง + หน้าตั้งค่า = ทุกเบราว์เซอร์ (รวม WebKit)
 * iPhone จริงต้องลองเอง: iOS ตัดไมค์/พัก AudioContext ตอนไปพื้นหลัง (เทสต์นี้จำลองผลลัพธ์ ไม่ใช่ตัว iOS)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/ios-call-sound";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });
const room = () => `/chat/c/${encodeURIComponent(JSON.parse(readFileSync(`${STATE}/is-room.json`, "utf8")) as string)}`;

type W = { __ac: AudioContext[]; __heard: number; __pc: RTCPeerConnection[]; __locks: string[]; __gumFail: boolean };
function spy() {
  const w = window as unknown as W;
  [w.__ac, w.__heard, w.__pc, w.__locks, w.__gumFail] = [[], 0, [], [], false];
  const AC = window.AudioContext;
  if (AC)
    window.AudioContext = class extends AC {
      constructor(o?: AudioContextOptions) {
        super(o);
        w.__ac.push(this);
      }
      createOscillator() {
        const o = super.createOscillator();
        const start = o.start.bind(o);
        o.start = (t?: number) => {
          if (this.state === "running") w.__heard++;
          start(t);
        };
        return o;
      }
    };
  const PC = window.RTCPeerConnection;
  if (PC)
    window.RTCPeerConnection = class extends PC {
      constructor(c?: RTCConfiguration) {
        super(c);
        w.__pc.push(this);
      }
    };
  const md = navigator.mediaDevices;
  if (md?.getUserMedia) {
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => (w.__gumFail ? Promise.reject(new DOMException("no", "NotAllowedError")) : gum(c));
  }
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request: async (k: string) => {
        w.__locks.push(`on:${k}`);
        const l = { released: false, release: async () => void (l.released || ((l.released = true), w.__locks.push("off"))) };
        return l;
      },
    },
  });
}
async function open(b: Browser, who: "is1" | "is2" | "nok", path: string, o: { ios?: boolean; lang?: string; width?: number } = {}) {
  const chrome = b.browserType().name() === "chromium";
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 360, height: 740 }, storageState: `${STATE}/${who}.json`, ...(chrome ? { permissions: ["camera", "microphone"] } : {}), ...(o.ios ? { userAgent: IPHONE } : {}) });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  if (!chrome) await ctx.addInitScript(fakeAudio);
  await ctx.addInitScript(spy);
  await ctx.addInitScript(() => localStorage.setItem("mic-explained", "1"));
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return page;
}
/** เบราว์เซอร์ทดสอบบน CI ไม่มีการ์ดเสียง (WebKit/Firefox อาจไม่มีวัน running) → context จำลองที่ต้องแตะก่อนจึงดัง เหมือน Safari */
function fakeAudio() {
  class Fake extends EventTarget {
    state = "suspended";
    currentTime = 0;
    destination = {};
    async resume() { if (this.state !== "closed" && (navigator.userActivation?.hasBeenActive ?? true)) this.state = "running"; }
    async suspend() { this.state = "suspended"; }
    async close() { this.state = "closed"; }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { type: "", frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; }
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = Fake;
}
const vis = (p: Page, v: "hidden" | "visible") =>
  p.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, v);
const heard = (p: Page) => p.evaluate(() => (window as unknown as W).__heard);
/** iOS พักเสียง: suspend ทุก context แล้วรอให้พักจริง */
const suspend = (p: Page) => p.evaluate(async () => { for (const a of (window as unknown as W).__ac) if (a.state === "running") await a.suspend(); return (window as unknown as W).__ac.map((a) => a.state); });
/** พลังเสียงที่ฝั่งนี้ได้รับสะสม (ไมค์จำลองส่งเสียงบี๊บ) */
const energy = (p: Page) =>
  p.evaluate(async () => {
    let e = 0;
    for (const r of (await (window as unknown as W).__pc.at(-1)!.getStats()).values()) if (r.type === "inbound-rtp" && r.kind === "audio") e += (r as { totalAudioEnergy?: number }).totalAudioEnergy ?? 0;
    return e;
  });
const grows = async (p: Page) => {
  const from = await energy(p);
  await expect.poll(() => energy(p), { timeout: 10_000 }).toBeGreaterThan(from);
};
const micOf = (p: Page) => p.evaluate(() => { const t = (window as unknown as W).__pc.at(-1)!.getSenders().find((s) => s.track?.kind === "audio")?.track; return t ? { id: t.id, live: t.readyState === "live", on: t.enabled } : null; });
/** iOS ตัดไมค์ตอนไปพื้นหลัง */
const killMic = (p: Page) => p.evaluate(() => (window as unknown as W).__pc.at(-1)!.getSenders().find((s) => s.track?.kind === "audio")!.track!.stop());

test("เสียง: ถูกพักแล้วกลับมา = ปลุกเอง · ปลุกไม่ขึ้น = context ใหม่แล้วดัง (ทุกเบราว์เซอร์)", async ({ browser }) => {
  const p = await open(browser, "nok", "/chat/settings/notifications");
  const ring = p.locator('[data-guide="ring"] button.btn-sm');
  await expect(async () => {
    await ring.click();
    expect(await heard(p)).toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
  await expect.poll(() => suspend(p)).not.toContain("running");
  await vis(p, "hidden");
  await vis(p, "visible");
  await expect.poll(() => p.evaluate(() => (window as unknown as W).__ac.at(-1)!.state)).toBe("running");
  // context พังถาวร (iOS "interrupted" ค้าง): resume ไม่มีผล → ต้องได้ตัวใหม่
  await p.evaluate(async () => {
    const a = (window as unknown as W).__ac.at(-1)!;
    await a.suspend();
    a.resume = () => new Promise(() => {});
  });
  await vis(p, "hidden");
  await vis(p, "visible");
  await p.waitForTimeout(1000);
  const before = await heard(p);
  await expect(async () => {
    await ring.click();
    await expect.poll(() => heard(p), { timeout: 1500 }).toBeGreaterThan(before);
  }).toPass({ timeout: 15_000 });
  expect(await p.evaluate(() => (window as unknown as W).__ac.length)).toBeGreaterThan(1);
});

test("ตั้งค่าแจ้งเตือนบน iPhone: วิธีเช็ก 2 อย่าง 6 ภาษา 320/360 ไม่ล้น · เครื่องอื่นไม่เห็น", async ({ browser }, info) => {
  for (const lang of LANGS) {
    const p = await open(browser, "nok", "/chat/settings/notifications", { ios: true, lang });
    const box = p.getByTestId("ios-sound-help");
    await expect(box.locator("li")).toHaveCount(2);
    for (const width of [320, 360]) {
      await p.setViewportSize({ width, height: 740 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${lang} ${width}`).toBe(0);
    }
    if (info.project.name === "chromium" && ["th", "en"].includes(lang)) {
      await box.scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${SHOTS}/settings-${lang}.png` });
    }
    await p.context().close();
  }
  const other = await open(browser, "nok", "/chat/settings/notifications");
  await expect(other.getByTestId("push-settings")).toBeVisible();
  await expect(other.getByTestId("push-blip")).toBeVisible();
  await expect(other.getByTestId("ios-sound-help")).toHaveCount(0);
});

test.describe("สายจริง (Chromium ปลอมเป็น iPhone)", () => {
  let b: Browser;
  test.beforeAll(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "ไมค์จำลอง — Chromium");
    b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  });
  test.afterAll(async () => b?.close());
  const ready = async (p: Page) => {
    await p.waitForSelector(".composer textarea");
    await expect(p.locator(".peer-status")).toHaveText(/ออนไลน์|Online/, { timeout: 10_000 });
  };
  async function talk(lang = "th") {
    const callee = await open(b, "is2", room(), { lang });
    const me = await open(b, "is1", room(), { ios: true, lang });
    await ready(me);
    await me.locator(".app-top button.ibtn-accent").first().click();
    await callee.locator(".call-overlay .call-btn.ok").click({ timeout: 15_000 });
    await expect(me.getByTestId("call-timer")).toBeVisible({ timeout: 20_000 });
    return { me, callee };
  }
  const end = async (me: Page, callee: Page) => {
    await me.locator(".call-overlay .call-btn.end").click();
    await expect(callee.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(() => me.evaluate(() => (window as unknown as W).__locks.at(-1))).toBe("off"); // วางแล้วเก็บงานแบบไม่รอกัน
    await me.context().close();
    await callee.context().close();
  };

  test("สายเข้าดังแม้ context ถูกพักระหว่างแอปอยู่พื้นหลัง", async () => {
    const callee = await open(b, "is2", "/chat/settings/notifications", { ios: true });
    // แตะก่อนหน้าเว็บพร้อม (เครื่อง CI ช้า) = ยังไม่มีใครฟัง → แตะซ้ำจนเสียงพร้อม
    await expect(async () => {
      await callee.locator("body").click({ position: { x: 5, y: 300 } });
      await expect.poll(() => callee.evaluate(() => (window as unknown as W).__ac.at(-1)?.state), { timeout: 1500 }).toBe("running");
    }).toPass({ timeout: 20_000 });
    const me = await open(b, "is1", room());
    await me.waitForSelector(".composer textarea");
    await suspend(callee); // ไม่มี visibilitychange ตามมา = เสียงเรียกเองต้องปลุก
    const before = await heard(callee);
    await expect(async () => {
      if (!(await me.locator(".call-overlay").count())) await me.locator(".app-top button.ibtn-accent").first().click();
      await expect.poll(() => heard(callee), { timeout: 6000 }).toBeGreaterThan(before);
    }).toPass({ timeout: 25_000 });
    await me.locator(".call-overlay .call-btn.end").click();
    await me.context().close();
    await callee.context().close();
  });

  test("ไมค์ถูกตัดตอนสลับแอป → กลับมาเสียงสองทางกลับเอง · เพื่อนเห็นว่าสลับแอป · ปิดไมค์ไว้ = ยังปิด · กันจอดับ · บอกครั้งเดียว", async () => {
    const { me, callee } = await talk();
    await expect(me.getByTestId("call-hint")).toContainText("ปิดจอหรือสลับแอป");
    await me.screenshot({ path: `${SHOTS}/note-th.png` });
    expect(await me.evaluate(() => (window as unknown as W).__locks)).toEqual(["on:screen"]);
    await grows(callee);
    await grows(me);
    const old = (await micOf(me))!;
    await killMic(me);
    await vis(me, "hidden");
    await expect(callee.getByTestId("call-peer-bg")).toBeVisible();
    await callee.screenshot({ path: `${SHOTS}/peer-th.png` });
    await vis(me, "visible");
    await expect(callee.getByTestId("call-peer-bg")).toHaveCount(0);
    await expect.poll(async () => (await micOf(me))?.live).toBe(true);
    const now = (await micOf(me))!;
    expect(now).toMatchObject({ on: true });
    expect(now.id).not.toBe(old.id);
    await grows(callee);
    await grows(me);
    await expect(me.getByTestId("call-resume")).toHaveCount(0);
    // เสียงอีกฝั่งหยุดเล่น = เล่นต่อเอง
    await me.getByTestId("call-remote").evaluate((v: HTMLVideoElement) => v.pause());
    await vis(me, "hidden");
    await vis(me, "visible");
    await expect.poll(() => me.getByTestId("call-remote").evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
    // ปิดไมค์ไว้แล้วถูกตัด = ได้ไมค์ใหม่ที่ยังปิด
    await me.getByTestId("call-mute").click();
    await killMic(me);
    await vis(me, "hidden");
    await vis(me, "visible");
    await expect.poll(() => micOf(me)).toMatchObject({ live: true, on: false });
    await expect(me.getByTestId("call-mute")).toHaveAttribute("aria-pressed", "true");
    await end(me, callee);
  });

  for (const lang of ["th", "en"])
    test(`กู้เองไม่ได้ = ปุ่มเดียวให้แตะ (เต็มจอและย่อจอ) → แตะแล้วเสียงกลับ · ${lang}`, async () => {
      const { me, callee } = await talk(lang);
      await killMic(me);
      await me.evaluate(() => ((window as unknown as W).__gumFail = true));
      await vis(me, "hidden");
      await vis(me, "visible");
      const btn = me.getByTestId("call-resume");
      await expect(btn).toBeVisible();
      expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await me.screenshot({ path: `${SHOTS}/resume-${lang}.png` });
      await me.getByTestId("call-minimize").click();
      await expect(btn).toBeVisible();
      for (const width of [320, 360]) {
        await me.setViewportSize({ width, height: 640 });
        expect(await me.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        const r = (await btn.boundingBox())!;
        expect(r.x >= 0 && r.x + r.width <= width).toBe(true);
      }
      await me.screenshot({ path: `${SHOTS}/resume-mini-${lang}.png` });
      await me.evaluate(() => ((window as unknown as W).__gumFail = false));
      await btn.click();
      await expect(btn).toHaveCount(0);
      await expect.poll(async () => (await micOf(me))?.live).toBe(true);
      await grows(callee);
      await me.getByTestId("call-mini-end").click();
      await expect(callee.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
      await me.context().close();
      await callee.context().close();
    });
});
