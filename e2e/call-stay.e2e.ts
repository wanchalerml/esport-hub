/**
 * #call-stay (issue #231 PR 2): คุยอยู่แล้วไปหน้าอื่นในแชท = สายไม่หลุด
 * สองเครื่องจริง (sy1 → sy2) + เพื่อนที่โทรซ้อน (sy3) · Chromium = WebRTC จริง · WebKit = WebRTC จริงถ้ามี ไม่มี (WebKit บน Linux) = ตัวแทนที่ "ต่อติด" เสมอ
 *   → ข้อที่วัดเสียงจริงวัดเฉพาะเมื่อเป็นของจริง ที่เหลือ (ตัวสาย · ไมค์ · socket · เวลา · ข้อความ) วัดทั้งสองเบราว์เซอร์
 */
import { mkdirSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-stay";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });

type W = { __pcs: RTCPeerConnection[]; __real: boolean; __rt: WebSocket[]; __sent: string[]; __load: number; __rx: [number, number][]; __mics: MediaStreamTrack[]; __paused: number };
let browser: Browser;
let br: "chromium" | "webkit";
test.beforeAll(async ({ browserName, browser: b }) => {
  test.skip(browserName === "firefox", "Chromium + WebKit ตามใบสั่ง");
  br = browserName as typeof br;
  browser = br === "chromium" ? await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }) : b;
});
test.afterAll(async () => {
  if (br === "chromium") await browser?.close();
});
const data = () => (JSON.parse(readFileSync(`${STATE}/call-stay.json`, "utf8")) as Record<string, { call: string; rooms: string[] }>)[br];
const chat = (room: string) => `/chat/c/${encodeURIComponent(room)}`;

/** IP ของเครื่องทดสอบ (WebKit ซ่อน IP เป็นชื่อ .local ถ้าไม่ได้ใช้ไมค์จริง · เครื่อง CI หาชื่อนี้ไม่เจอเป็นบางครั้ง = ICE ค้าง checking) */
const LAN = Object.values(networkInterfaces()).flat().find((x) => x?.family === "IPv4" && !x.internal)?.address ?? "127.0.0.1";

function spy(lan: string) {
  const w = window as unknown as W;
  Object.assign(w, { __pcs: [], __rt: [], __sent: [], __rx: [], __mics: [], __paused: 0, __load: Math.random(), __real: !!window.RTCPeerConnection });
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(u: string | URL, p?: string | string[]) {
      super(u, p);
      if (String(u).includes("/api/rt/")) {
        w.__rt.push(this);
        const n = w.__rt.length, L = ((window as unknown as { __L: string[] }).__L ??= []);
        const room = decodeURIComponent(String(u)).split("/rt/")[1].slice(0, 12);
        for (const k of ["open", "close"]) this.addEventListener(k, () => L.push(`${Math.round(performance.now())} ws${n} ${k} ${room}`));
        this.addEventListener("message", (e) => String(e.data).includes('"call"') && L.push(`${Math.round(performance.now())} ws${n} < ${String(e.data).slice(0, 230)}`));
        L.push(`${Math.round(performance.now())} ws${n} new ${room}`);
      }
    }
    send(d: string) {
      if (this.url.includes("/api/rt/")) w.__sent.push(String(d));
      if (String(d).includes('"call"')) ((window as unknown as { __L: string[] }).__L ??= []).push(`${Math.round(performance.now())} ws${w.__rt.indexOf(this) + 1} > ${String(d).slice(0, 230)}`);
      super.send(d);
    }
  } as typeof WebSocket;
  // ไมค์จำลองเสียงต่อเนื่อง (Chromium มีไมค์จำลองอยู่แล้ว แต่ดังเป็นจังหวะ)
  const md = navigator.mediaDevices ?? {};
  if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: md });
  const real = md.getUserMedia?.bind(md);
  md.getUserMedia = async (c) => {
    let s: MediaStream;
    try {
      const M = (window as unknown as { __mode?: string }).__mode;
      const ac = M === "1" ? ((w as unknown as { __one?: AudioContext }).__one ??= new AudioContext()) : new AudioContext();
      void ac.resume();
      const o = ac.createOscillator();
      const d = ac.createMediaStreamDestination();
      o.connect(d);
      o.start();
      s = d.stream;
      if (M === "3") for (const t of s.getAudioTracks()) {
        const stop = t.stop.bind(t);
        t.stop = () => (o.disconnect(), void ac.close(), stop());
      }
      if (c?.video && real) for (const t of (await real({ video: c.video })).getVideoTracks()) s.addTrack(t);
    } catch {
      s = new MediaStream();
    }
    w.__mics.push(...s.getAudioTracks());
    return s;
  };
  if (!w.__real) {
    // ตัวแทน: รับ SDP ครบสองฝั่ง = ต่อติด
    class Stub extends EventTarget {
      connectionState = "new";
      signalingState = "stable";
      iceConnectionState = "new";
      localDescription: unknown = null;
      remoteDescription: unknown = null;
      onconnectionstatechange: (() => void) | null = null;
      onicecandidate = null;
      ontrack = null;
      senders: { track: MediaStreamTrack | null; getParameters: () => object; setParameters: () => Promise<void>; replaceTrack: () => Promise<void> }[] = [];
      addTrack(t: MediaStreamTrack) {
        const s = { track: t as MediaStreamTrack | null, getParameters: () => ({ encodings: [{}] }), setParameters: async () => {}, replaceTrack: async () => {} };
        this.senders.push(s);
        return s;
      }
      removeTrack() {}
      getSenders() { return this.senders; }
      getReceivers() { return []; }
      getTransceivers() { return []; }
      async createOffer() { return { type: "offer", sdp: "v=0\r\n" }; }
      async createAnswer() { return { type: "answer", sdp: "v=0\r\n" }; }
      async setLocalDescription(d: unknown) { this.localDescription = d; this.go(); }
      async setRemoteDescription(d: unknown) { this.remoteDescription = d; this.go(); }
      async addIceCandidate() {}
      async getStats() { return new Map(); }
      go() {
        if (!this.localDescription || !this.remoteDescription || this.connectionState !== "new") return;
        this.connectionState = this.iceConnectionState = "connected";
        setTimeout(() => this.onconnectionstatechange?.(), 0);
      }
      close() { this.connectionState = "closed"; }
    }
    (window as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = Stub;
  }
  const PC = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends PC {
    constructor(c?: RTCConfiguration) {
      super(c);
      w.__pcs.push(this);
      const n = w.__pcs.length, L = ((window as unknown as { __L: string[] }).__L ??= []);
      for (const k of ["connectionstatechange", "iceconnectionstatechange", "signalingstatechange", "icegatheringstatechange"]) this.addEventListener(k, () => L.push(`${Math.round(performance.now())} pc${n} ${this.connectionState}/${this.iceConnectionState}/${this.signalingState}/${this.iceGatheringState}`));
    }
    close() {
      if ((window as unknown as { __mode?: string }).__mode === "2") for (const x of this.getSenders()) x.track?.stop();
      super.close();
    }
    // แทนการค้นชื่อ mDNS ของเครือข่ายจริงเท่านั้น — ICE/DTLS/เสียงยังเป็นของจริง
    addIceCandidate(c?: RTCIceCandidateInit | RTCIceCandidate | null) {
      return super.addIceCandidate(c?.candidate ? { candidate: c.candidate.replace(/[0-9a-f-]{36}\.local/g, lan), sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } : (c ?? undefined));
    }
  };
  // ทุก 250 ms (หน้าที่อยู่หลังจอเบราว์เซอร์ถ่วงเหลือ ~1 วิ → จดเวลาไว้ด้วย): จำนวนแพ็กเก็ตเสียงที่ได้รับ (อยู่ข้ามหน้า ถ้าหน้าไม่ถูกโหลดใหม่) · element เสียงหยุดไหม
  let run = 0;
  setInterval(async () => {
    const p = w.__pcs.at(-1);
    if ((window as unknown as { __nostats?: boolean }).__nostats) return;
    if (!p || p.connectionState !== "connected") return;
    let n = 0;
    (await p.getStats()).forEach((s) => {
      if (s.type === "inbound-rtp" && s.kind === "audio") n += s.packetsReceived ?? 0;
    });
    w.__rx.push([performance.now(), n]);
    const v = document.querySelector<HTMLVideoElement>(".call-remote");
    // ย้าย element ข้ามหน้า = เบราว์เซอร์สั่งหยุดแวบเดียวแล้วเล่นต่อ → นับช่วงที่หยุดติดกันนานสุด
    run = !v || (v.srcObject && v.paused) ? run + 1 : 0;
    w.__paused = Math.max(w.__paused, run);
  }, 250);
}
async function open(who: 1 | 2 | 3, path: string, o: { width?: number; height?: number; lang?: string } = {}) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 384, height: o.height ?? 830 }, storageState: `${STATE}/sy${br[0]}${who}.json`, ...(br === "chromium" ? { permissions: ["camera", "microphone"] } : {}) });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  await ctx.addInitScript(spy, LAN);
  await ctx.addInitScript((m) => void ((window as unknown as { __mode?: string }).__mode = m), process.env.MODE ?? "0");
  await ctx.addInitScript(() => localStorage.setItem("mic-explained", "1"));
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  if (path.includes("/c/")) await page.waitForFunction(() => (window as unknown as W).__rt.at(-1)?.readyState === 1);
  return page;
}
async function talk(o: Parameters<typeof open>[2] = {}, video = false) {
  const b = await open(2, chat(data().call));
  const a = await open(1, chat(data().call), o);
  await expect(a.locator(".peer-status")).toHaveText(/ออนไลน์|Online/, { timeout: 10_000 });
  if (video) await a.getByTestId("hdr-video").click();
  else await a.locator(".app-top button.ibtn-accent").first().click();
  await b.getByRole("button", { name: "รับสาย" }).click({ timeout: 15_000 });
  for (const p of [a, b]) await expect(p.getByTestId("call-timer")).toBeVisible({ timeout: 20_000 });
  return { a, b };
}
const secs = async (p: Page, id = "call-mini-timer") => {
  const [m, s] = (await p.getByTestId(id).innerText()).split(":").map(Number);
  return m * 60 + s;
};
const st = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as W;
    const live = w.__pcs.filter((x) => x.connectionState !== "closed");
    return { load: w.__load, pcs: w.__pcs.length, live: live.length, mics: w.__mics.length, mic: w.__mics.at(-1)?.readyState ?? "none", hang: w.__sent.filter((x) => x.includes('"hangup"')).length };
  });
/** เสียงขาเข้าต่อเนื่องไหม: Opus ส่ง 50 แพ็กเก็ต/วิ (โทนต่อเนื่อง ไม่มีช่วงเงียบ) → ช่วงที่ขาด = เวลาทั้งหมด − แพ็กเก็ต × 20 ms · ไม่ขึ้นกับความถี่ที่วัด */
const heard = (p: Page) =>
  p.evaluate(() => {
    const r = (window as unknown as W).__rx;
    const ms = r.at(-1)![0] - r[0][0];
    const got = (r.at(-1)![1] - r[0][1]) * 20;
    return { ms: Math.round(ms), got, lost: Math.round(ms - got), n: r.length };
  });
const mini = (p: Page) => expect(p.getByTestId("call-mini")).toBeVisible();
const done = (...ps: Page[]) => Promise.all(ps.map((p) => p.context().close()));
/** เดินไปห้องอื่นผ่านรายการแชท (แตะแบบผู้ใช้) */
async function visit(p: Page, room: string) {
  if (!p.url().endsWith("/home")) await p.locator(".app-top a.back").first().click();
  await p.waitForURL("**/home");
  await p.locator(`main a[href="${chat(room)}"]`).first().click();
  await p.waitForURL((u) => u.pathname === chat(room) || decodeURIComponent(u.pathname) === decodeURIComponent(chat(room)));
  await p.waitForSelector(".composer textarea");
}

test("คุยอยู่ → 3 ห้อง ส่งข้อความ → เพื่อน ตั้งค่า → กลับมา: สายเดิม เสียงสองทางไม่ขาด เวลาไม่เริ่มใหม่ อีกฝั่งไม่เห็นว่าหลุด", async () => {
  test.setTimeout(120_000);
  const { a, b } = await talk();
  let asked = 0;
  a.on("dialog", (d) => (asked++, void d.dismiss()));
  await b.evaluate(() => {
    const w = window as unknown as { __away: number };
    w.__away = 0;
    new MutationObserver(() => document.querySelector('[data-testid="call-peer-away"]') && w.__away++).observe(document.body, { childList: true, subtree: true });
  });
  const s0 = await st(a);
  await a.getByTestId("call-minimize").click();
  let t = await secs(a);
  for (const [i, room] of data().rooms.entries()) {
    await visit(a, room);
    await mini(a);
    const text = `ระหว่างโทร ${i} ${Date.now()}`;
    await a.locator(".composer textarea").fill(text);
    await a.locator(".composer textarea").press("Enter");
    await expect(a.locator(".msgs")).toContainText(text);
    await expect(a.locator(".bubble.pending, .msg.pending")).toHaveCount(0);
    await a.waitForTimeout(1200); // คุยอยู่ในห้องนี้สักพัก ให้วัดเสียงต่อเนื่องได้
    const now = await secs(a);
    expect(now).toBeGreaterThan(t);
    t = now;
  }
  await a.locator(".app-top a.back").first().click();
  for (const tab of ["/friends", "/settings"]) {
    await a.locator(`.tabbar a[href$="${tab}"]`).click();
    await a.waitForURL(`**${tab}`);
    await mini(a);
  }
  // เลื่อนหน้ายาว = แถบยังอยู่ใต้หัว
  await a.evaluate(() => window.scrollTo(0, 400));
  await expect(a.getByTestId("call-mini")).toBeInViewport();
  // แตะแถบ = กลับห้องของสายแบบจอเต็ม
  await a.getByTestId("call-expand").click();
  await a.waitForURL((u) => decodeURIComponent(u.pathname) === decodeURIComponent(chat(data().call)));
  await expect(a.getByTestId("call-timer")).toBeVisible();
  expect(await secs(a, "call-timer")).toBeGreaterThanOrEqual(t);
  await a.waitForSelector(".composer textarea", { state: "attached" });
  const s1 = await st(a);
  expect(s1).toEqual(s0); // หน้าไม่โหลดใหม่ · ตัวสายเดิม ไมค์เดิม ไม่ส่งวาง
  expect(s1).toMatchObject({ pcs: 1, live: 1, mic: br === "chromium" ? "live" : s1.mic });
  expect(asked).toBe(0);
  expect(await b.evaluate(() => (window as unknown as { __away: number }).__away)).toBe(0);
  if (await a.evaluate(() => (window as unknown as W).__real)) {
    for (const p of [a, b]) {
      const g = await heard(p);
      expect(g.ms, JSON.stringify(g)).toBeGreaterThan(3000);
      expect(g.lost, `เสียงขาดรวมไม่เกิน 0.6 วิ ${JSON.stringify(g)}`).toBeLessThan(600);
    }
    // หยุดค้าง = ผิด · เจอ 1 ครั้ง (250 ms) ระหว่างย้ายได้ (WebKit) — เสียงที่ขาดจริงคุมด้วย lost < 600 ms ข้างบน
    expect(await a.evaluate(() => (window as unknown as W).__paused)).toBeLessThanOrEqual(1);
  }
  // อีกฝั่งวาง = จบถูกฝั่ง
  await b.locator(".call-btn.end").click();
  await expect(a.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await expect(a.getByTestId("call-ended")).toBeVisible();
  await done(a, b);
});

test("วางจากหน้าอื่น: ทั้งสองฝั่งจบ · socket ของสายปิดตาม · โทรใหม่ได้ทันที", async () => {
  const { a, b } = await talk();
  await a.getByTestId("call-minimize").click();
  await visit(a, data().rooms[1]);
  await a.getByTestId("call-mini-end").click();
  await expect(b.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await expect(a.getByTestId("call-ended")).toBeVisible();
  await expect.poll(() => a.evaluate(() => (window as unknown as W).__rt.filter((s) => s.readyState === 1).length)).toBe(1); // เหลือของห้องที่เปิดอยู่
  await expect(a.getByTestId("call-ended")).toHaveCount(0, { timeout: 10_000 });
  await visit(a, data().call);
  await a.locator(".app-top button.ibtn-accent").first().click();
  await expect(b.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await a.locator(".call-btn.end").click();
  await done(a, b);
});

test("กดโทรก่อน socket ของห้องเปิดเสร็จ: คำสั่งโทรไม่หาย อีกฝั่งดัง · วางก่อนต่อได้ = อีกฝั่งไม่ดัง", async () => {
  const b = await open(2, chat(data().call));
  const a = await open(1, "/chat/home");
  // จากนี้ socket ของห้องใช้เวลาเปิด 4 วิ
  await a.evaluate(() => {
    const WS = window.WebSocket;
    window.WebSocket = class extends WS {
      up = false;
      get readyState() {
        return super.readyState === 1 && !this.up ? 0 : super.readyState;
      }
      set onopen(f: (() => void) | null) {
        this.addEventListener("open", () => setTimeout(() => ((this.up = true), f?.()), 4000));
      }
    } as typeof WebSocket;
  });
  const sent = (t: string) => a.evaluate((t) => (window as unknown as W).__sent.filter((x) => x.includes(`"${t}"`)).length, t);
  const call = async () => {
    await visit(a, data().call);
    await a.locator(".app-top button.ibtn-accent").first().click();
    await expect(a.locator(".call-btn.end")).toBeVisible({ timeout: 3000 });
    expect(await sent("invite")).toBe(0); // ยังไม่ได้ต่อจริง
  };
  await call();
  await a.locator(".call-btn.end").click();
  await a.waitForFunction(() => (window as unknown as W).__rt.at(-1)?.readyState === 1);
  await a.waitForTimeout(1000);
  expect([await sent("invite"), await sent("hangup")]).toEqual([0, 0]);
  await expect(b.locator(".call-overlay")).toHaveCount(0);
  await a.locator(".app-top a.back").first().click();
  await a.waitForURL("**/home");
  await call();
  await expect(b.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await b.getByRole("button", { name: "รับสาย" }).click();
  for (const p of [a, b]) await expect(p.getByTestId("call-timer")).toBeVisible({ timeout: 20_000 });
  await done(a, b);
});

test("เน็ตหลุดตอนอยู่ห้องอื่น = ต่อใหม่ สายเดิม · แอปกดวางจากแจ้งเตือนตอนอยู่หน้าเพื่อน = จบสาย", async () => {
  const { a, b } = await talk();
  await a.getByTestId("call-minimize").click();
  await visit(a, data().rooms[0]);
  await a.evaluate(() => (window as unknown as W).__rt.forEach((s) => s.readyState === 1 && s.close(4000, "net")));
  await expect(b.getByTestId("call-peer-away")).toHaveCount(0, { timeout: 10_000 });
  await a.waitForTimeout(2500);
  await mini(a);
  await expect(b.getByTestId("call-timer")).toBeVisible();
  await a.locator(".app-top a.back").first().click();
  await a.locator('.tabbar a[href$="/friends"]').click();
  await a.waitForURL("**/friends");
  await a.evaluate(() => window.dispatchEvent(new Event("arena-call-hangup")));
  await expect(b.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await done(a, b);
});

// WebKit บน Linux: หน้าของ A ล่มเอง (SIGSEGV ใน gst_audio_resampler_resample ของ GStreamer) ราว 3% ตอนเครื่องโหลดหนัก — core dump ตรงกันทุกครั้ง
// ไม่ใช่โค้ดแอป (Safari ไม่ใช้ GStreamer) · ลองเลี่ยงแล้ว 5 แบบไม่หาย (รอสายแรกปิด · ไม่อ่านสถิติ · AudioContext เดียว · หยุดไมค์ก่อนปิดสาย · ปิด AudioContext)
test("สายที่สองเข้าตอนอยู่ห้องอื่น: ปฏิเสธ = คุยต่อ · รับ = วางสายแรก แล้วต่อสายใหม่ (แม้เปิดห้องนั้นอยู่แล้ว)", async () => {
  test.setTimeout(200_000);
  const { a, b } = await talk();
  await a.getByTestId("call-minimize").click();
  await visit(a, data().rooms[0]);
  const c = await open(3, chat(data().rooms[0]));
  await c.locator(".app-top button.ibtn-accent").first().click();
  await expect(a.locator(".ring-screen")).toBeVisible({ timeout: 10_000 });
  await a.locator(".ring-screen .call-btn.end").click();
  await expect(c.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await mini(a);
  await expect(b.getByTestId("call-timer")).toBeVisible();
  await c.locator(".app-top button.ibtn-accent").first().click();
  await a.locator(".ring-screen .call-btn.ok").click({ timeout: 10_000 });
  await expect(b.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  try {
    for (const p of [a, c]) await expect(p.getByTestId("call-timer")).toBeVisible({ timeout: 20_000 });
  } catch (e) {
    for (const [n, p] of [["a", a], ["c", c]] as const) {
      const L0 = await p.evaluate(() => [...(window as unknown as { __L: string[] }).__L, `state ${(window as unknown as W).__pcs.map((x) => `${x.connectionState}/${x.iceConnectionState}/${x.signalingState}`)} ${document.querySelector(".call-overlay")?.textContent?.slice(0, 200)}`]).catch((e) => [String(e)]);
      for (const x of L0.slice(-90)) console.log("DIAG0", n, x);
      const L = await p.evaluate(async () => {
        const w = window as unknown as W & { __L: string[] };
        const out = [...w.__L, `url ${location.href} vis ${document.visibilityState} mics ${w.__mics.map((t) => t.readyState)} now ${Math.round(performance.now())}`, `txt ${document.querySelector(".call-overlay")?.textContent?.slice(0, 200)}`];
        const p = w.__pcs.at(-1);
        out.push(`pc ${p?.connectionState}/${p?.iceConnectionState}/${p?.signalingState}`);
        const g = p && (await Promise.race([p.getStats(), new Promise<null>((r) => setTimeout(() => r(null), 3000))]));
        if (!g) out.push("stat HANG");
        else g.forEach((x) => /candidate|transport/.test(x.type) && out.push(`stat ${JSON.stringify(x).slice(0, 330)}`));
        return out;
      }).catch((e) => [String(e)]);
      for (const x of L.slice(-90)) console.log("DIAG", n, x);
    }
    throw e;
  }
  expect(await st(a)).toMatchObject({ pcs: 2, live: 1 });
  await a.locator(".call-btn.end").click();
  await expect(c.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await done(a, b, c);
});

test("ระหว่างสาย: อัดเสียง/โทรในห้องอื่น = บอกเหตุผล ไม่แย่งไมค์ · ลิงก์ออกนอกแชท = ถามก่อน · ปิดหน้า = อีกฝั่งจบ", async () => {
  const { a, b } = await talk();
  const mics = (await st(a)).mics;
  await a.getByTestId("call-minimize").click();
  await visit(a, data().rooms[0]);
  await a.locator(".app-top button.ibtn-accent").first().click();
  await expect(a.getByText("กำลังโทรอยู่ วางสายก่อนแล้วลองใหม่")).toBeVisible();
  const mic = a.locator(".composer .mic-btn");
  await mic.dispatchEvent("pointerdown", { pointerId: 1, button: 0 });
  await expect(a.getByText("กำลังโทรอยู่ อัดเสียงได้หลังวางสาย")).toBeVisible();
  await mic.dispatchEvent("pointerup", { pointerId: 1, button: 0 });
  expect((await st(a)).mics).toBe(mics);
  let asked = "";
  a.once("dialog", (d) => ((asked = d.message()), void d.dismiss()));
  await a.evaluate(() => {
    const x = document.createElement("a");
    x.href = "/ride";
    x.textContent = "Ride";
    x.id = "out";
    document.querySelector(".composer")!.insertAdjacentElement("afterbegin", x);
  });
  await a.locator("#out").click();
  expect(asked).toContain("ออกจากแชท = วางสาย");
  await mini(a);
  await a.close({ runBeforeUnload: false });
  await a.context().close();
  await expect(b.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await done(b);
});

test("ย้อนกลับ: หน้าอื่น = หน้าก่อนหน้า · ห้องของสาย = กติกาเดิม · แอป Android ถามแล้วได้คำตอบตรงหน้า", async () => {
  const { a, b } = await talk();
  const back = () => a.evaluate(() => (window as unknown as { __arenaBack: () => string }).__arenaBack());
  const url = a.url();
  expect(await back()).toBe("handled"); // จอเต็ม = ย่อ
  await mini(a);
  await a.waitForFunction(() => !!(history.state as { __arenaCall?: string } | null)?.__arenaCall);
  expect(await back()).toBe("background");
  await a.locator(".app-top a.back").first().click();
  await a.waitForURL("**/home");
  await a.locator('.tabbar a[href$="/friends"]').click();
  await a.waitForURL("**/friends");
  expect(await back()).toBe(""); // หน้าอื่น = แอปย้อนหน้าให้
  await a.goBack({ waitUntil: "commit" });
  await a.waitForURL("**/home");
  await mini(a);
  await a.goBack({ waitUntil: "commit" });
  await a.waitForURL(url);
  await a.waitForSelector(".composer textarea");
  await mini(a);
  await expect(b.getByTestId("call-timer")).toBeVisible();
  // แตะแถบจากหน้าอื่น → เต็มจอ → ย้อน = ย่อ → ย้อน = หน้าก่อนหน้า
  await a.locator(".app-top a.back").first().click();
  await a.waitForURL("**/home");
  await a.getByTestId("call-expand").click();
  await a.waitForURL(url);
  await a.waitForFunction(() => !!(history.state as { __arenaCall?: string } | null)?.__arenaCall);
  await a.goBack({ waitUntil: "commit" }).catch(() => {});
  await mini(a);
  expect(a.url()).toBe(url);
  await a.waitForFunction(() => !!(history.state as { __arenaCall?: string } | null)?.__arenaCall);
  await a.goBack({ waitUntil: "commit" }).catch(() => {});
  await a.waitForURL("**/home");
  await mini(a);
  // วางที่หน้าอื่น แล้วย้อน = ไม่ติดขั้นค้าง
  await a.getByTestId("call-mini-end").click();
  await a.goBack({ waitUntil: "commit" });
  await a.waitForURL(url);
  await a.waitForFunction(() => !(history.state as { __arenaCall?: string } | null)?.__arenaCall);
  await done(a, b);
});

for (const [name, w, h, lang] of [["360-th", 360, 740, "th"], ["360-en", 360, 740, "en"], ["1280-th", 1280, 800, "th"]] as const)
  test(`ภาพ ${name}: วิดีโอ แถบและภาพลอยตามไปห้องอื่น รายการ เพื่อน ตั้งค่า`, async () => {
    test.skip(br !== "chromium", "ภาพ + กล้องจำลอง — Chromium");
    const { a, b } = await talk({ width: w, height: h, lang }, true);
    await a.getByTestId("call-minimize").click();
    const shot = async (n: string) => {
      await mini(a);
      await expect(a.locator(".sk-list, .skeleton, .sk")).toHaveCount(0);
      await expect(a.locator(".call-remote")).toBeInViewport();
      const r = await a.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const [m, v] = [box(".call-mini"), box(".call-remote")];
        const hdr = [...document.querySelectorAll(".app-top")].map((x) => x.getBoundingClientRect()).filter((x) => x.height && x.left <= m.left + 1).at(-1);
        return { over: document.documentElement.scrollWidth - innerWidth, gapTop: hdr ? m.top - hdr.bottom : 0, floatUnder: v.top - m.bottom, floatRight: innerWidth - v.right, floatEnd: innerHeight - v.bottom };
      });
      expect(r.over).toBeLessThanOrEqual(0);
      expect(r.gapTop).toBeGreaterThanOrEqual(-1);
      expect(r.floatUnder).toBeGreaterThan(0);
      expect(r.floatRight).toBeGreaterThanOrEqual(0);
      expect(r.floatEnd).toBeGreaterThanOrEqual(0);
      await a.screenshot({ path: `${SHOTS}/${n}-${name}.png` });
    };
    await shot("own");
    await visit(a, data().rooms[1]);
    await shot("room");
    if (w < 1024) await a.locator(".app-top a.back").first().click();
    else await a.locator('.tabbar a[href$="/home"].tab').click();
    await a.waitForURL("**/home");
    await shot("list");
    for (const t of ["friends", "settings"]) {
      await a.locator(`.tabbar a[href$="/${t}"]`).click();
      await a.waitForURL(`**/${t}`);
      await shot(t);
    }
    await a.getByTestId("call-mini-end").click();
    await done(a, b);
  });
