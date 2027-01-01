/**
 * #call-record (issue #280): บันทึกเสียงสาย 1:1 — ขออนุญาตก่อน · ไฟล์อยู่ในเครื่องคนอัด · เห็นป้ายทั้งสองจอ
 * สายจริงบน Chromium · ไมค์จำลองเป็นเสียงความถี่คงที่คนละค่า → ตรวจจากไฟล์ที่ได้ว่ามีเสียงใครบ้าง · คู่ rec1 → rec2 (serial)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import * as en from "../src/i18n/locales/en";
import * as ko from "../src/i18n/locales/ko";
import * as lo from "../src/i18n/locales/lo";
import * as th from "../src/i18n/locales/th";
import * as vi from "../src/i18n/locales/vi";
import * as zh from "../src/i18n/locales/zh-Hans";

const DICTS = { th, en, "zh-Hans": zh, ko, lo, vi };

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-record";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });
const A_HZ = 440;
const B_HZ = 1000;
const A2_HZ = 1600;
const dm = () => `/chat/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { recDm: string }).recDm)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (ไมค์จำลอง) — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
});
test.afterAll(async () => browser?.close());

type Opt = { hz: number[]; ask?: number; seen?: number; max?: number; old?: boolean };
type W = { __rt: WebSocket[]; __block: boolean; __sent: unknown[]; __mics: MediaStreamTrack[]; __recAskMs?: number; __recSeenMs?: number; __recMaxMs?: number };
function rig(o: Opt) {
  const w = window as unknown as W;
  Object.assign(w, { __rt: [], __block: false, __sent: [], __mics: [], __recAskMs: o.ask, __recSeenMs: o.seen, __recMaxMs: o.max });
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(u: string | URL, p?: string | string[]) {
      const rt = String(u).includes("/api/rt/");
      super(rt && w.__block ? String(u).replace("/api/rt/", "/api/rt-offline/") : u, p);
      if (rt) w.__rt.push(this);
    }
    send(d: string) {
      if (this.url.includes("/api/rt/")) w.__sent.push(d);
      super.send(d);
    }
  } as typeof WebSocket;
  if (o.old) {
    // หน้ารุ่นเก่า: ไม่รู้จักสัญญาณบันทึก
    const on = Object.getOwnPropertyDescriptor(WS.prototype, "onmessage")!;
    Object.defineProperty(WS.prototype, "onmessage", { ...on, set(this: WebSocket, f: (e: MessageEvent) => void) { on.set!.call(this, (e: MessageEvent) => (String(e.data).includes('"action":"rec"') ? undefined : f(e))); } });
  }
  let n = 0;
  MediaDevices.prototype.getUserMedia = async () => {
    const ac = new AudioContext();
    void ac.resume();
    const osc = ac.createOscillator();
    osc.frequency.value = o.hz[Math.min(n++, o.hz.length - 1)];
    const g = ac.createGain();
    g.gain.value = 0.3;
    const d = ac.createMediaStreamDestination();
    osc.connect(g).connect(d);
    osc.start();
    w.__mics.push(...d.stream.getAudioTracks());
    return d.stream;
  };
}
const open = async (who: "rec1" | "rec2", o: Opt, lang = "th", ua?: string) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", acceptDownloads: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS_2X ? 2 : 1, storageState: `${STATE}/${who}.json`, permissions: ["microphone"], ...(ua ? { userAgent: ua } : {}) });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  await ctx.addInitScript(rig, o);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${dm()}`);
  await page.waitForFunction(() => (window as unknown as W).__rt.some((s) => s.readyState === 1));
  return { ctx, page };
};
/** rec1 โทร rec2 รับ จนคุยกันได้ */
async function talk(a: Partial<Opt> = {}, b: Partial<Opt> = {}, lang = "th", ua?: string) {
  const B = await open("rec2", { hz: [B_HZ], ...b }, lang);
  const A = await open("rec1", { hz: [A_HZ], ...a }, lang, ua);
  await A.page.locator(".app-top button.ibtn-accent").first().click();
  await B.page.locator(".call-btn.ok").click({ timeout: 15_000 });
  for (const p of [A.page, B.page]) await expect(p.locator(".call-ui[data-phase=active]")).toBeVisible({ timeout: 20_000 });
  return { a: A.page, b: B.page, close: async () => { await A.ctx.close(); await B.ctx.close(); } };
}
const ask = async (p: Page) => {
  await p.getByTestId("call-more").click();
  await p.getByTestId("call-rec").click();
};
const begin = async (a: Page, b: Page) => {
  await ask(a);
  await b.getByTestId("rec-allow").click();
  for (const p of [a, b]) await expect(p.getByTestId("rec-on")).toBeVisible();
};
const hangup = (p: Page) => p.locator(".call-actions .call-btn.end").click();
const drop = (p: Page) => p.evaluate(() => { const w = window as unknown as W; w.__block = true; for (const s of w.__rt) if (s.readyState === 1) s.close(4000, "net"); });
const back = (p: Page) => p.evaluate(() => void ((window as unknown as W).__block = false));

/** บันทึกไฟล์จากถาด แล้ววัดความดังของแต่ละความถี่ต่อช่วง 0.5 วิ */
async function saved(p: Page, i = 0) {
  const item = p.getByTestId("rec-item").nth(i);
  const [d] = await Promise.all([p.waitForEvent("download"), item.getByTestId("rec-save").click()]);
  const b64 = readFileSync((await d.path())!).toString("base64");
  const got = await p.evaluate(async ([data, hz]) => {
    const raw = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
    const buf = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(raw.buffer);
    const x = buf.getChannelData(0);
    const n = buf.sampleRate / 2;
    const level = (f: number, at: number) => {
      let re = 0, im = 0;
      for (let k = 0; k < n; k++) {
        const t = (2 * Math.PI * f * k) / buf.sampleRate;
        re += x[at + k] * Math.cos(t);
        im += x[at + k] * Math.sin(t);
      }
      return (2 * Math.hypot(re, im)) / n;
    };
    const out: Record<string, number[]> = {};
    for (const f of hz as number[]) out[f] = Array.from({ length: Math.floor(x.length / n) }, (_, s) => level(f, s * n));
    return { sec: buf.duration, out };
  }, [b64, [A_HZ, B_HZ, A2_HZ]] as [string, number[]]);
  const heard = (f: number) => got.out[f].filter((v) => v > 0.02).length / 2;
  return { name: d.suggestedFilename(), bytes: Buffer.from(b64, "base64").length, sec: got.sec, heard };
}

test("ขอ → อนุญาต → ป้ายทั้งสองจอ → ไฟล์มีเสียงทั้งสองฝั่ง · ปิดไมค์ = ไม่มีเสียงเรา · ไม่มีเสียงออกเครือข่าย · ลบต้องถาม", async () => {
  test.setTimeout(90_000);
  const { a, b, close } = await talk();
  const sent: string[] = [];
  a.on("request", (r) => r.method() !== "GET" && sent.push(`${r.url()} ${r.headers()["content-type"] ?? ""} ${r.postDataBuffer()?.length ?? 0}`));
  await ask(a);
  await expect(b.getByTestId("rec-ask")).toContainText("Rec One ขอบันทึกเสียงสนทนานี้ไว้ในเครื่องของเขา");
  await expect(a.getByTestId("rec-wait")).toBeVisible();
  await a.waitForTimeout(1000);
  await expect(a.getByTestId("rec-on")).toHaveCount(0); // ยังไม่อนุญาต = ไม่อัด
  await a.screenshot({ path: `${SHOTS}/ask-caller.png` });
  await b.screenshot({ path: `${SHOTS}/ask-callee.png` });
  await b.getByTestId("rec-allow").click();
  for (const p of [a, b]) await expect(p.getByTestId("rec-on")).toContainText("กำลังบันทึก");
  await a.waitForTimeout(3000);
  await a.screenshot({ path: `${SHOTS}/on-caller.png` });
  await b.screenshot({ path: `${SHOTS}/on-callee.png` });
  await b.getByTestId("rec-stop").click(); // อีกฝั่งหยุดได้
  for (const p of [a, b]) await expect(p.getByTestId("rec-on")).toHaveCount(0);
  // ครั้งที่สอง = ต้องขอใหม่ · ปิดไมค์
  await a.getByTestId("call-mute").click();
  await begin(a, b);
  await a.waitForTimeout(3000);
  await hangup(a); // วางสาย = ปิดไฟล์
  await expect(a.getByTestId("rec-item")).toHaveCount(2);
  await expect(b.getByTestId("rec-tray")).toHaveCount(0);
  await a.screenshot({ path: `${SHOTS}/tray.png` });
  // ฟังในหน้าได้
  expect(await a.getByTestId("rec-play").first().evaluate(async (x: HTMLAudioElement) => (await x.play(), await new Promise((r) => setTimeout(r, 500)), x.pause(), x.currentTime))).toBeGreaterThan(0.1);
  const one = await saved(a, 0);
  expect(one.name).toMatch(/^AaiixZ-call-\d{4}-\d\d-\d\d-\d{6}\.(m4a|webm|ogg)$/);
  expect(one.heard(A_HZ)).toBeGreaterThanOrEqual(1.5);
  expect(one.heard(B_HZ)).toBeGreaterThanOrEqual(1.5);
  const two = await saved(a, 1);
  expect(two.heard(A_HZ)).toBe(0);
  expect(two.heard(B_HZ)).toBeGreaterThanOrEqual(1.5);
  // ไม่มีคำขอที่มีเสียง: ไม่มีชนิดไฟล์เสียง/ก้อนใหญ่ และ WebSocket ส่งแต่ข้อความ
  expect(sent.filter((s) => /audio|octet|multipart/.test(s) || Number(s.split(" ").pop()) > 4000)).toEqual([]);
  expect(await a.evaluate(() => (window as unknown as W).__sent.filter((x) => typeof x !== "string" || (x.includes('"rec"') && x.length > 200)).length)).toBe(0);
  await close();
});

test("ไม่อนุญาต · ไม่ตอบ · หน้าเก่า · ยกเลิกคำขอ = ไม่มีไฟล์", async () => {
  test.setTimeout(90_000);
  const t1 = await talk({}, { ask: 1500 });
  await ask(t1.a);
  await t1.b.getByTestId("rec-deny").click();
  await expect(t1.a.getByTestId("rec-note")).toContainText("Rec Two ไม่ได้อนุญาตให้บันทึก");
  await ask(t1.a);
  await expect(t1.b.getByTestId("rec-ask")).toBeVisible();
  await expect(t1.b.getByTestId("rec-ask")).toHaveCount(0, { timeout: 4000 }); // ไม่ตอบ = ไม่อนุญาต
  await expect(t1.a.getByTestId("rec-wait")).toHaveCount(0);
  await ask(t1.a);
  await expect(t1.b.getByTestId("rec-ask")).toBeVisible();
  await t1.a.getByTestId("rec-wait").getByRole("button").click();
  await expect(t1.b.getByTestId("rec-ask")).toHaveCount(0);
  await ask(t1.a); // ครั้งที่ 4 ในสายเดียว
  await expect(t1.a.getByTestId("rec-note")).toHaveText("บันทึกเสียงในสายนี้ไม่ได้");
  await hangup(t1.a);
  await expect(t1.a.getByTestId("call-ended")).toBeVisible();
  await expect(t1.a.getByTestId("rec-tray")).toHaveCount(0);
  await t1.close();
  const t2 = await talk({ seen: 1500 }, { old: true });
  await ask(t2.a);
  await expect(t2.a.getByTestId("rec-note")).toContainText("ให้อัปเดตหรือเปิดแชทใหม่", { timeout: 5000 });
  await hangup(t2.a);
  await expect(t2.a.getByTestId("rec-tray")).toHaveCount(0);
  await t2.close();
});

test("เน็ตหลุดแล้วต่อกลับ = หยุดชั่วคราวแล้วอัดต่อไฟล์เดิม · อีกฝั่งกดหยุดตอนเราหลุด = หยุดเมื่อต่อกลับ · สลับไมค์กลางสาย = ยังมีเสียงเรา", async () => {
  test.setTimeout(90_000);
  const { a, b, close } = await talk({ hz: [A_HZ, A2_HZ] });
  await begin(a, b);
  await a.waitForTimeout(1500);
  await drop(b);
  await expect(a.getByTestId("call-peer-away")).toBeVisible();
  await a.waitForTimeout(3500); // ไม่อัดช่วงที่อีกฝั่งสั่งหยุดไม่ถึง
  await back(b);
  await expect(a.getByTestId("call-peer-away")).toHaveCount(0, { timeout: 8000 });
  for (const p of [a, b]) await expect(p.getByTestId("rec-on")).toBeVisible();
  // ไมค์ถูกตัด แล้วกลับมาที่หน้า = ไมค์ใหม่ (ทางเดิมของแอป)
  await a.evaluate(() => {
    (window as unknown as W).__mics.at(-1)!.stop();
    window.dispatchEvent(new Event("focus"));
  });
  await a.waitForFunction(() => (window as unknown as W).__mics.length > 1);
  await a.waitForTimeout(2500);
  await drop(a);
  await b.getByTestId("rec-stop").click();
  await back(a);
  await expect(a.getByTestId("rec-on")).toHaveCount(0, { timeout: 8000 });
  await expect(a.getByTestId("rec-note")).toContainText("หยุดบันทึกแล้ว");
  await expect(a.locator(".call-ui[data-phase=active]")).toBeVisible(); // สายยังอยู่
  await hangup(a);
  const f = await saved(a);
  expect(f.heard(A_HZ)).toBeGreaterThanOrEqual(1);
  expect(f.heard(A2_HZ)).toBeGreaterThanOrEqual(1);
  expect(f.sec).toBeLessThan(9); // ช่วงหลุด 3.5 วิไม่อยู่ในไฟล์
  await close();
});

test("ย่อจอ · หน้าอื่น · มีอะไรบัง = ป้ายยังเห็นและกดหยุดได้ · ครบเวลาสูงสุดหยุดเอง · ยังไม่บันทึก = ถามก่อนลบและเตือนก่อนปิดหน้า", async () => {
  test.setTimeout(90_000);
  const { a, b, close } = await talk({ max: 9000 });
  await begin(a, b);
  await a.getByTestId("call-minimize").click();
  await expect(a.locator(".call-mini-sound").getByTestId("rec-on")).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/mini.png` });
  await a.locator(".app-top a").first().click(); // ออกไปหน้าอื่นในแชท
  await expect(a).not.toHaveURL(/\/c\//);
  await expect(a.getByTestId("rec-on")).toBeVisible();
  await a.screenshot({ path: `${SHOTS}/other-page.png` });
  // แผ่นเต็มจอทับ
  await a.evaluate(() => {
    const d = document.createElement("div");
    d.id = "cover";
    d.style.cssText = "position:fixed;inset:0;z-index:1000;background:#000";
    document.body.appendChild(d);
  });
  await expect(a.getByTestId("rec-float")).toBeVisible();
  await a.evaluate(() => document.getElementById("cover")!.remove());
  await expect(a.getByTestId("rec-float")).toHaveCount(0);
  // ครบเพดาน
  for (const p of [a, b]) await expect(p.getByTestId("rec-on")).toHaveCount(0, { timeout: 15_000 });
  await a.getByTestId("call-mini-end").click();
  const item = a.getByTestId("rec-item");
  await expect(item).toBeVisible();
  await a.waitForTimeout(6500); // การ์ดจบสายหายไปแล้ว ถาดยังอยู่
  await expect(item).toBeVisible();
  const warned = () => a.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await warned()).toBe(true);
  await item.getByTestId("rec-del").click();
  await expect(item).toContainText("ยังไม่ได้บันทึกไฟล์นี้");
  await item.getByTestId("rec-del-yes").click();
  await expect(item).toHaveCount(0);
  expect(await warned()).toBe(false);
  await close();
});

test("แอป Android = ไม่มีปุ่ม · สวิตช์ปิด = ไม่มีปุ่ม", async () => {
  test.setTimeout(60_000);
  const t1 = await talk({}, {}, "th", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36 ArenaApp/1");
  await t1.a.getByTestId("call-more").click();
  await expect(t1.a.getByTestId("call-share")).toBeVisible();
  await expect(t1.a.getByTestId("call-rec")).toHaveCount(0);
  // อีกฝั่ง (เว็บ) ขอแอปได้ และแอปเห็นแผ่นถาม
  await t1.a.locator(".call-more-x").click();
  await ask(t1.b);
  await expect(t1.a.getByTestId("rec-ask")).toBeVisible();
  await t1.a.keyboard.press("Escape"); // Esc = ไม่อนุญาต สายอยู่ต่อ
  await expect(t1.b.getByTestId("rec-note")).toContainText("ไม่ได้อนุญาต");
  await expect(t1.a.locator(".call-ui[data-phase=active]:not([data-mini])")).toBeVisible();
  await t1.close();
  // สวิตช์ปิด = /calls/ice ไม่มี record
  const off = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/rec1.json`, permissions: ["microphone"] });
  const B = await open("rec2", { hz: [B_HZ] });
  await off.addInitScript(rig, { hz: [A_HZ] });
  const a = await off.newPage();
  await a.route("**/api/calls/ice**", async (r) => {
    const res = await r.fetch();
    const { record, ...rest } = (await res.json()) as { record?: boolean };
    expect(record).toBe(true);
    await r.fulfill({ response: res, json: rest });
  });
  await a.goto(`${BASE}${dm()}`);
  await a.waitForFunction(() => (window as unknown as W).__rt.some((s) => s.readyState === 1));
  await a.locator(".app-top button.ibtn-accent").first().click();
  await B.page.locator(".call-btn.ok").click({ timeout: 15_000 });
  await expect(a.locator(".call-ui[data-phase=active]")).toBeVisible({ timeout: 20_000 });
  await a.getByTestId("call-more").click();
  await expect(a.getByTestId("call-share")).toBeVisible();
  await expect(a.getByTestId("call-rec")).toHaveCount(0);
  await off.close();
  await B.ctx.close();
});

for (const [l, d] of Object.entries(DICTS))
  test(`${l}: แผ่นขอ ป้าย ถาด 320/390/1280 · ตัวหนังสือ 100/150% ไม่ล้น ปุ่ม ≥ 44px`, async () => {
    test.setTimeout(90_000);
    const { a, b, close } = await talk({}, {}, l);
    const sizes = async (p: Page, sel: string) => {
      for (const width of [320, 390, 1280]) for (const font of [1, 1.5]) {
        await p.setViewportSize({ width, height: width === 1280 ? 800 : 640 });
        await p.evaluate((f) => document.documentElement.style.setProperty("--arena-ts", String(f)), font);
        const bad = await p.locator(sel).first().evaluate((box) => {
          const out: string[] = [];
          for (const e of [box, ...box.querySelectorAll("button, span, p, h2, audio")]) {
            const r = e.getBoundingClientRect();
            if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`ล้น ${e.textContent}`);
            if (e.tagName === "BUTTON" && (r.height < 43.9 || e.scrollWidth > e.clientWidth + 1)) out.push(`ปุ่ม ${e.textContent} ${r.height}`);
          }
          return out;
        });
        expect(bad, `${l} ${sel} ${width} ${font}`).toEqual([]);
        const r = await p.locator(`${sel} button`).last().boundingBox();
        expect(r!.y + r!.height, `${l} ${sel} ${width} ${font} ปุ่มพ้นจอ`).toBeLessThanOrEqual((p.viewportSize()!.height));
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => document.documentElement.style.removeProperty("--arena-ts"));
    };
    await ask(a);
    await expect(b.getByTestId("rec-ask")).toContainText(d.u.callRec.askTitle.replace("{name}", "Rec One"));
    await sizes(b, ".rec-ask .rec-card");
    await b.screenshot({ path: `${SHOTS}/ask-${l}.png` });
    await b.getByTestId("rec-allow").click();
    await expect(a.getByTestId("rec-on")).toContainText(d.u.callRec.on);
    await sizes(a, ".rec-bar");
    await a.getByTestId("call-minimize").click();
    await sizes(a, ".rec-bar");
    await a.getByTestId("call-mini-end").click();
    await sizes(a, ".rec-tray .rec-card");
    await a.screenshot({ path: `${SHOTS}/tray-${l}.png` });
    await close();
  });
