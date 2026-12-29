/**
 * #ios-proof (issue 237): ขับแอปเปลือกบน iPhone จำลอง + Chromium บนเครื่องเดียวกัน (อีกฝั่งของสาย) · เซิร์ฟเวอร์ทดสอบในเครื่องเท่านั้น
 * ใช้: node apps/ios/proof/run.mjs   (ต้องมี .app ที่ APP=... และเซิร์ฟเวอร์ที่ https://localhost:8790)
 * MOCK=1 = แทนแอปด้วย Chromium เพื่อลองสคริปต์บน Linux
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const BASE = "https://localhost:8790";
const OUT = process.env.OUT ?? "apps/ios/out";
const MOCK = process.env.MOCK === "1";
const APP = process.env.APP;
const APP_NOBG = process.env.APP_NOBG; // ตัวเดียวกันแต่ไม่มี UIBackgroundModes (ตัวเทียบข้อ 5)
const BUNDLE = "com.aaiixz.proof";
const BG_SEC = Number(process.env.BG_SEC ?? 45);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = {};
const save = () => writeFileSync(`${OUT}/results.json`, JSON.stringify(R, null, 2));
const step = async (name, fn) => {
  const t = Date.now();
  try {
    R[name] = await fn();
  } catch (e) {
    R[name] = { error: String(e?.stack ?? e).slice(0, 1500) };
  }
  if (R[name] && typeof R[name] === "object") R[name].sec = Math.round((Date.now() - t) / 1000);
  save();
  console.log(`== ${name}`, JSON.stringify(R[name]));
};
const until = async (fn, ms = 20_000, what = "") => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`รอไม่เจอ: ${what}`);
    await sleep(400);
  }
};
const sim = (...a) => execFileSync("xcrun", ["simctl", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 });

let n = 0;
class IosApp {
  constructor(udid) {
    this.udid = udid;
  }
  install(app) {
    sim("install", this.udid, app);
    for (const s of ["microphone", "camera"]) sim("privacy", this.udid, "grant", s, BUNDLE);
    this.docs = `${sim("get_app_container", this.udid, BUNDLE, "data").trim()}/Documents`;
  }
  launch(env = {}) {
    rmSync(`${this.docs}/cmd.json`, { force: true });
    execFileSync("xcrun", ["simctl", "launch", this.udid, BUNDLE], { env: { ...process.env, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [`SIMCTL_CHILD_${k}`, v])) }, timeout: 180_000 });
  }
  front() {
    sim("launch", this.udid, BUNDLE);
  }
  home() {
    // หน้าโฮม · สั่งไม่ได้ = เปิดแอปตั้งค่าทับแทน (แอปเราไปพื้นหลังเหมือนกัน)
    try {
      sim("launch", this.udid, "com.apple.springboard");
    } catch {
      sim("launch", this.udid, "com.apple.Preferences");
    }
  }
  kill() {
    sim("terminate", this.udid, BUNDLE);
  }
  shot(name) {
    sim("io", this.udid, "screenshot", `${OUT}/${name}.png`);
  }
  log() {
    return existsSync(`${this.docs}/log.txt`) ? readFileSync(`${this.docs}/log.txt`, "utf8") : "";
  }
  async js(js, ms = 20_000) {
    const id = `${Date.now()}-${++n}`;
    writeFileSync(`${this.docs}/cmd.tmp`, JSON.stringify({ id, js }));
    renameSync(`${this.docs}/cmd.tmp`, `${this.docs}/cmd.json`);
    const f = `${this.docs}/res-${id}.json`;
    const end = Date.now() + ms;
    while (!existsSync(f)) {
      if (Date.now() > end) throw new Error(`แอปไม่ตอบใน ${ms} ms`);
      await sleep(100);
    }
    const r = JSON.parse(readFileSync(f, "utf8"));
    rmSync(f);
    if (r.error) throw new Error(r.error);
    return r.ok === undefined ? undefined : JSON.parse(r.ok);
  }
}
class MockApp {
  async install() {}
  async launch() {
    this.b ??= await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
    this.c ??= await this.b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 393, height: 852 }, permissions: ["microphone"] });
    this.p = await this.c.newPage();
    await this.p.goto(`${BASE}/chat/login`);
  }
  front() {}
  home() {}
  async kill() {
    await this.p.close();
  }
  async shot(name) {
    await this.p.screenshot({ path: `${OUT}/${name}.png` });
  }
  log() {
    return "";
  }
  async js(js) {
    return JSON.parse(await this.p.evaluate(`(async()=>{${js}})()`));
  }
}
/** รันฟังก์ชันในหน้าเว็บของแอป (คืนค่าเป็น JSON) */
const call = (app, fn, arg, ms) => app.js(`return JSON.stringify(await (${fn.toString()})(${JSON.stringify(arg ?? null)}) ?? null)`, ms);
const go = async (app, path) => {
  await call(app, (p) => void setTimeout(() => (location.href = p), 50), path);
  await sleep(800);
  let at = null;
  await until(async () => ((at = await call(app, () => [document.readyState, location.pathname + location.search], null, 5000)), at[0] === "complete" && at[1] === path), 30_000, path).catch((e) => {
    throw new Error(`${e.message} · ตอนนี้อยู่ ${JSON.stringify(at)}`);
  });
  await sleep(1200);
};

// ---------- ฝั่งเบราว์เซอร์ (สมัครบัญชีทดสอบ) ----------
const host = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const api = (p, path, body, method = "POST") =>
  p.evaluate(
    async ([path, body, method]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path, { method, headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" }, body: body ? JSON.stringify(body) : undefined });
      return r.json();
    },
    [path, body, method],
  );
async function signup(who, name) {
  const c = await host.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", permissions: ["microphone"], viewport: { width: 390, height: 800 } });
  const p = await c.newPage();
  await p.goto(`${BASE}/chat/login`);
  await p.fill("input[type=email]", `${who}@example.com`);
  await p.click("form button.btn-primary");
  await p.goto(await p.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"));
  await p.fill("input[name=username]", who);
  const dn = p.locator("input[name=display_name]");
  if (await dn.count()) await dn.fill(name);
  await p.click("form button.btn-primary");
  await p.waitForURL("**/home");
  await api(p, "/chat/api/me/onboarding", { birth_date: "1998-04-10", country_zone: "th", username: who });
  return p;
}
const a0 = await signup("proof_app", "iPhone Proof");
const b0 = await signup("proof_web", "Web Proof");
await api(b0, "/chat/api/friends/requests", { token: (await api(a0, "/chat/api/friends", null, "GET")).link.token });
for (const r of (await api(a0, "/chat/api/friends", null, "GET")).requests.incoming) await api(a0, `/chat/api/friends/requests/${r.request_id}/accept`, {});
const room = `dm:${(await api(a0, "/chat/api/dms", { user_id: (await api(b0, "/chat/api/me", null, "GET")).id })).id}`;
const roomPath = `/chat/c/${encodeURIComponent(room)}`;
for (let i = 0; i < 6; i++) await api(i % 2 ? a0 : b0, `/chat/api/rooms/${encodeURIComponent(room)}/messages`, { content: `ข้อความทดสอบ ${i} ภาษาไทยมีสระบนล่าง ปู่ทึ่ง`, nonce: crypto.randomUUID() });
await a0.context().close();

// ---------- ในหน้าเว็บของแอป ----------
const loginJs = async (app) => {
  await call(app, () => {
    const i = document.querySelector("input[type=email]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "proof_app@example.com");
    i.dispatchEvent(new Event("input", { bubbles: true }));
    setTimeout(() => document.querySelector("form button.btn-primary").click(), 300);
  });
  const href = await until(() => call(app, () => document.querySelector('a[href*="/api/auth/email/verify"]')?.href ?? null), 20_000, "ลิงก์ล็อกอินทดสอบ");
  await call(app, (h) => void setTimeout(() => (location.href = h), 50), href);
  await until(() => call(app, () => location.pathname.endsWith("/home") && document.readyState === "complete", null, 5000), 30_000, "/home");
  await sleep(1500);
};
const me = (app) => call(app, async () => { const r = await fetch("/chat/api/me"); return { status: r.status, username: (await r.json().catch(() => ({}))).username ?? null }; });
/** ล้นขวา · ของกดได้ที่ทับรอยบาก/แถบล่าง (นับเฉพาะที่เห็นอยู่บนจอ) */
const layout = (app) =>
  call(app, () => {
    const t = document.createElement("div");
    t.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
    document.body.append(t);
    const c = getComputedStyle(t);
    const sa = { top: parseFloat(c.paddingTop), bottom: parseFloat(c.paddingBottom) };
    t.remove();
    const bad = { top: [], bottom: [], right: [] };
    for (const e of document.querySelectorAll("button,a,input,textarea,select,h1,h2,.app-top strong")) {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight) continue;
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
      if (!hit || !(e.contains(hit) || hit.contains(e))) continue;
      const id = `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} "${(e.innerText || e.getAttribute("aria-label") || "").slice(0, 20)}" ${Math.round(r.top)}-${Math.round(r.bottom)}`;
      if (r.top < sa.top - 0.5) bad.top.push(id);
      if (r.bottom > innerHeight - sa.bottom + 0.5 && getComputedStyle(e).position !== "static") bad.bottom.push(id);
      else if (r.bottom > innerHeight - sa.bottom + 0.5 && e.closest(".tabbar,.composer")) bad.bottom.push(id);
      if (r.right > innerWidth + 0.5) bad.right.push(id);
    }
    return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, safeArea: sa, overflowX: document.documentElement.scrollWidth - innerWidth, bad };
  });
const shots = async (app, dev) => {
  const out = {};
  for (const [k, p] of [["home", "/chat/home"], ["room", roomPath], ["settings", "/chat/settings"]]) {
    await go(app, p);
    if (k === "room") await until(() => call(app, () => !!document.querySelector(".composer textarea")), 20_000, "ห้องแชท");
    await app.shot(`${k}-${dev}`);
    out[k] = await layout(app);
  }
  return out;
};
/** เสียงสังเคราะห์แทนไมค์ + จดตัวสาย + นาฬิกาของหน้า (ช่องว่าง = หน้าโดนพัก) */
const arm = (device) => {
  const w = window;
  w.__mic = [];
  w.__pcs = [];
  const PC = w.RTCPeerConnection;
  w.RTCPeerConnection = class extends PC {
    constructor(c) {
      super(c);
      w.__pcs.push(this);
    }
  };
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  // device = ใช้ไมค์ที่เครื่องให้มา (iPhone จำลอง = ไมค์จำลองของ WebKit) แล้วจดว่าโดนปิดตอนไหน
  if (device === true)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const m = await real(c);
      const t = m.getAudioTracks()[0];
      for (const e of ["mute", "unmute", "ended"]) t.addEventListener(e, () => w.__mic.push([e, Date.now()]));
      return m;
    };
  else navigator.mediaDevices.getUserMedia = async () => {
    const ac = (w.__ac ??= new AudioContext());
    await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 1500))]);
    const o = ac.createOscillator();
    const g = ac.createGain();
    g.gain.value = 0.3;
    const d = ac.createMediaStreamDestination();
    o.connect(g).connect(d);
    o.start();
    return d.stream;
  };
  localStorage.setItem("mic-explained", "1");
  w.__tick = [];
  setInterval(() => w.__tick.push(Date.now()), 250);
};
const rtc = async () => {
  const p = (window.__pcs ?? []).at(-1);
  if (!p) return { state: "none", n: (window.__pcs ?? []).length };
  const o = { state: p.connectionState, inPk: 0, energy: 0, outPk: 0, pair: null, vis: document.visibilityState, ac: window.__ac?.state ?? null, t: Date.now() };
  const s = [...(await p.getStats()).values()];
  for (const x of s) {
    if (x.type === "inbound-rtp" && x.kind === "audio") (o.inPk += x.packetsReceived ?? 0), (o.energy += x.totalAudioEnergy ?? 0);
    if (x.type === "outbound-rtp" && x.kind === "audio") o.outPk += x.packetsSent ?? 0;
    if (x.type === "candidate-pair" && x.state === "succeeded" && (x.nominated || x.selected)) o.pair = [x.localCandidateId, x.remoteCandidateId].map((i) => s.find((y) => y.id === i)?.candidateType ?? "?").join("/");
  }
  return o;
};
const hostPage = async () => {
  const p = await b0.context().newPage();
  await p.addInitScript(`(${arm.toString()})()`);
  await p.goto(`${BASE}${roomPath}`);
  await p.waitForSelector(".composer textarea");
  await sleep(2500);
  return p;
};
const dial = async (app, device = false) => {
  await go(app, roomPath);
  await until(() => call(app, () => !!document.querySelector(".composer textarea")), 20_000, "ห้องแชท");
  await call(app, arm, device);
  const web = await hostPage();
  await call(app, () => void document.querySelector(".app-top button.ibtn-accent").click());
  await web.locator(".call-btn.ok").first().click({ timeout: 20_000 });
  await until(async () => (await call(app, rtc)).state === "connected" && (await web.evaluate(rtc)).state === "connected", 30_000, "สายต่อติดสองฝั่ง");
  return web;
};
const hang = async (web) => {
  await web.locator(".call-btn.end").first().click().catch(() => {});
  await sleep(1500);
  await web.close();
};

const run = async (dev, udid, full) => {
  const app = MOCK ? new MockApp() : new IosApp(udid);
  await app.install(APP);
  await app.launch();
  await until(() => call(app, () => !!document.querySelector("input[type=email]"), null, 5000), 90_000, "หน้าเข้าสู่ระบบ");
  await sleep(1500);
  await app.shot(`login-${dev}`);
  await step(`env-${dev}`, () => call(app, async () => ({ ua: navigator.userAgent, secure: isSecureContext, arenaApp: document.documentElement.hasAttribute("data-arena-app"), serviceWorker: "serviceWorker" in navigator, push: "PushManager" in window, notification: "Notification" in window })));
  await step(`1-login-${dev}`, () => layout(app));
  await step(`0-blocked-${dev}`, () => call(app, async () => ({ external: await fetch("https://example.com/", { mode: "no-cors" }).then(() => "ออกเน็ตได้", (e) => `ถูกกัน: ${e.message}`) })));
  await loginJs(app);
  await step(`1-layout-${dev}`, () => shots(app, dev));
  await step(`2-cookie-${dev}`, async () => {
    const before = await me(app);
    await sleep(3000);
    await app.kill();
    await sleep(2000);
    await app.launch();
    await until(() => call(app, () => document.readyState === "complete" && location.pathname, null, 5000), 60_000, "เปิดแอปใหม่");
    await sleep(2500);
    const after = await me(app);
    await app.shot(`relaunch-${dev}`);
    return { before, after, path: await call(app, () => location.pathname) };
  });
  if (!full) return;
  await step("4-api", () =>
    call(app, async () => {
      const out = { mediaDevices: !!navigator.mediaDevices, getUserMedia: typeof navigator.mediaDevices?.getUserMedia, RTCPeerConnection: typeof window.RTCPeerConnection, wakeLock: "wakeLock" in navigator, setSinkId: "setSinkId" in HTMLMediaElement.prototype };
      const lim = (p) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("ไม่ตอบใน 8 วิ")), 8000))]);
      for (const [k, c] of [["mic", { audio: true }], ["camera", { video: true }]])
        out[k] = await lim(navigator.mediaDevices.getUserMedia(c)).then((s) => { const t = s.getTracks()[0]; const r = `ได้ ${t.kind} "${t.label}" ${t.readyState} muted=${t.muted}`; s.getTracks().forEach((x) => x.stop()); return r; }, (e) => `${e.name}: ${e.message}`);
      return out;
    }, null, 30_000));
  await step("4-call", async () => {
    const web = await dial(app);
    const [a1, w1] = [await call(app, rtc), await web.evaluate(rtc)];
    await sleep(8000);
    const [a2, w2] = [await call(app, rtc), await web.evaluate(rtc)];
    await app.shot(`call-${dev}`);
    await hang(web);
    return { pair: a2.pair, app: { inPk: a2.inPk - a1.inPk, energy: +(a2.energy - a1.energy).toFixed(3) }, web: { inPk: w2.inPk - w1.inPk, energy: +(w2.energy - w1.energy).toFixed(3) }, secs: 8 };
  });
  let installed = true;
  /** ไปหน้าอื่น BG_SEC วิ ระหว่างสาย: อีกฝั่งได้เสียงต่อกี่วิ · หน้าเว็บโดนพักไหม */
  const bg = (audio, device, session0 = audio) => async () => {
    await app.kill();
    if (!MOCK && installed !== audio) await app.install(audio ? APP : APP_NOBG);
    installed = audio;
    await sleep(1500);
    await app.launch(session0 ? { PROOF_AUDIO: "1" } : {});
    await until(() => call(app, () => document.readyState === "complete", null, 5000), 60_000, "เปิดแอป");
    await sleep(3000);
    const session = (await me(app)).status;
    if (session !== 200) {
      await until(() => call(app, () => !!document.querySelector("input[type=email]"), null, 5000), 20_000, "ช่องอีเมล");
      await loginJs(app);
    }
    const web = await dial(app, device);
    await sleep(3000);
    // อัตราก่อนไปหน้าจออื่น (เครื่องจำลองสร้างเสียงสังเคราะห์ช้า จึงต้องเทียบกับตัวเอง)
    const f0 = await web.evaluate(rtc);
    await sleep(8000);
    const f1 = await web.evaluate(rtc);
    const frontPerSec = +(((f1.inPk - f0.inPk) * 1000) / (f1.t - f0.t)).toFixed(1);
    const t0 = Date.now();
    await app.home();
    const line = [];
    for (let i = 0; i < BG_SEC; i++) {
      await sleep(1000);
      const r = await web.evaluate(rtc);
      line.push([Math.round((Date.now() - t0) / 1000), r.inPk, +r.energy.toFixed(3), r.state]);
      if (i === 5 && !MOCK) await app.shot(`background-${audio ? (session0 ? "audio" : "bgmode") : "control"}-${device ? "mic" : "tone"}`);
    }
    const t1 = Date.now();
    await app.front();
    await sleep(4000);
    const back = await call(app, rtc, null, 20_000).catch((e) => ({ error: String(e) }));
    const mic = await call(app, (t0) => (window.__mic ?? []).map(([e, t]) => `${e} @${((t - t0) / 1000).toFixed(1)}s`), t0).catch((e) => String(e));
    const gaps = await call(app, (from) => { const t = (window.__tick ?? []).filter((x) => x > from - 1000); let max = 0; for (let i = 1; i < t.length; i++) max = Math.max(max, t[i] - t[i - 1]); return { ticks: t.length, maxGapMs: max }; }, t0).catch((e) => ({ error: String(e) }));
    await sleep(3000);
    const after = await web.evaluate(rtc);
    await hang(web);
    let heard = 0;
    for (let i = 1; i < line.length; i++) if (line[i][1] > line[i - 1][1] && line[i][2] > line[i - 1][2]) heard++;
    const beats = app.log().split("\n").filter((l) => l.endsWith(" beat") && Number(l.split(" ")[0]) > t0 && Number(l.split(" ")[0]) < t1).length;
    const bgPerSec = +((line.at(-1)[1] - line[0][1]) / Math.max(1, line.at(-1)[0] - line[0][0])).toFixed(1);
    const events = app.log().split("\n").filter((l) => Number(l.split(" ")[0]) > t0 - 60_000 && !l.endsWith(" beat")).map((l) => `${((Number(l.split(" ")[0]) - t0) / 1000).toFixed(1)}s ${l.split(" ").slice(1).join(" ")}`);
    return { frontPerSec, bgPerSec, events, sessionAfterInstall: session, mic, bgSec: Math.round((t1 - t0) / 1000), webHeardSec: heard, lastHeard: line.at(-1), nativeBeats: beats, page: gaps, back, after: { state: after.state, inPk: after.inPk }, every10: line.filter((_, i) => i % 10 === 9) };
  };
  // tone = เสียงสังเคราะห์ (ไม่ใช่การจับไมค์) · mic = ไมค์จำลองของ iPhone จำลอง
  await step("5-audio-tone", bg(true, false));
  await step("5-audio-mic", bg(true, true));
  await step("5-bgmode-mic", bg(true, true, false)); // UIBackgroundModes อย่างเดียว ไม่ตั้ง AVAudioSession เอง
  await step("5-control-tone", bg(false, false));
  await step("5-control-mic", bg(false, true));
  writeFileSync(`${OUT}/app-log.txt`, app.log());
};

if (MOCK) await run("mock", "", true);
else {
  // สองขนาดจอ: เล็กสุดที่มีปุ่มโฮม (ไม่มีรอยบาก) + ใหญ่มี Dynamic Island
  const list = Object.entries(JSON.parse(sim("list", "devices", "available", "-j")).devices).flatMap(([rt, d]) => (rt.includes("iOS") ? d.map((x) => ({ ...x, rt })) : []));
  const types = JSON.parse(sim("list", "devicetypes", "-j")).devicetypes;
  const runtime = JSON.parse(sim("list", "runtimes", "-j")).runtimes.filter((r) => r.isAvailable && r.platform === "iOS").at(-1);
  const pick = (re, name) => {
    const d = list.filter((x) => re.test(x.name) && x.rt === runtime.identifier).at(-1);
    if (d) return d;
    const t = types.filter((x) => re.test(x.name)).at(-1);
    return { name: t.name, udid: sim("create", name, t.identifier, runtime.identifier).trim() };
  };
  const small = pick(/^iPhone SE \(3rd/, "proof-se");
  const big = pick(/^iPhone \d+ Pro Max$/, "proof-max");
  R.devices = { runtime: runtime.name, small: small.name, big: big.name };
  console.log(R.devices);
  for (const [k, d, full] of [["big", big, true], ["small", small, false]]) {
    sim("boot", d.udid);
    execFileSync("xcrun", ["simctl", "bootstatus", d.udid, "-b"], { timeout: 600_000, stdio: "ignore" });
    sim("keychain", d.udid, "add-root-cert", process.env.CA);
    sim("status_bar", d.udid, "override", "--time", "9:41");
    await run(k, d.udid, full).catch((e) => ((R[`run-${k}`] = { error: String(e?.stack ?? e).slice(0, 1500) }), console.log(R[`run-${k}`])));
    save();
    try { sim("io", d.udid, "screenshot", `${OUT}/last-${k}.png`); } catch {}
    sim("shutdown", d.udid);
  }
}
save();
await host.close();
process.exit(0);
