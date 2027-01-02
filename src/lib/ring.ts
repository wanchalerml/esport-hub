"use client";
/**
 * เสียงเรียกเข้า/เสียงรอสาย (#esport-ring-groupcall) — สังเคราะห์ด้วย WebAudio เอง (ไม่มีไฟล์เสียงของคนอื่น = ไม่มีปัญหาลิขสิทธิ์)
 * - เบราว์เซอร์บล็อกเสียงอัตโนมัติ → ปลดล็อกตอนผู้ใช้แตะจอครั้งแรก (unlockAudio)
 * - ตั้งค่าในเครื่อง: เสียงเรียก เปิด/ปิด · ห้ามรบกวน (ไม่ดัง/ไม่สั่น แสดงแถบเงียบ ๆ)
 */
let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let nodes: { stop: () => void }[] = [];

const KEY_RING = "ring-sound";
const KEY_DND = "ring-dnd";
const read = (k: string, d: boolean) => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : v === "1";
  } catch {
    return d;
  }
};
const write = (k: string, v: boolean) => {
  try {
    localStorage.setItem(k, v ? "1" : "0");
  } catch {
    // ไม่มี storage
  }
};
const KEY_MSG = "msg-sound";
export const ringPrefs = () => ({ sound: read(KEY_RING, true), dnd: read(KEY_DND, false), msg: read(KEY_MSG, true) });
export const setMsgSound = (v: boolean) => write(KEY_MSG, v);
export const setRingSound = (v: boolean) => write(KEY_RING, v);
export const setDnd = (v: boolean) => write(KEY_DND, v);

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  return ctx;
}

/** context ตัวนี้เคยดังได้แล้ว · ปลุกไม่ขึ้น = ใช้ต่อไม่ได้ การแตะครั้งถัดไปสร้างใหม่ */
let ranOnce = false;
let stuck = false;
let waking: Promise<AudioContext | null> | null = null;
let turn = 0;
const WAKE_MS = 800;
/** iOS: resume() ของ context ที่ถูกพัก ("interrupted") อาจค้างไม่ตอบ → จำกัดเวลา */
async function resumed(a: AudioContext): Promise<boolean> {
  await Promise.race([a.resume().catch(() => {}), new Promise((r) => setTimeout(r, WAKE_MS))]);
  return a.state === "running";
}
function renew(): AudioContext | null {
  const old = ctx;
  ctx = null;
  if (old && old.state !== "closed") void old.close().catch(() => {});
  return audio();
}
/**
 * #ios-call-sound: ปลุกเสียงให้กลับมา running (iOS พัก context ทุกครั้งที่แอปไปพื้นหลัง · WebKit bug 291892)
 * tap = เรียกจากการแตะ (สร้าง/ปลุกในจังหวะแตะเลย — หลัง await เบราว์เซอร์ไม่นับว่าเป็นการแตะแล้ว)
 */
export function wakeAudio(tap = false): Promise<AudioContext | null> {
  const a = stuck && tap ? renew() : audio();
  if (stuck && tap) stuck = false;
  else if (a?.state === "running") {
    ranOnce = true;
    return Promise.resolve(a);
  } else if (waking && !tap) return waking;
  if (!a) return Promise.resolve(null);
  const mine = ++turn;
  waking = (async () => {
    if (a.state !== "closed" && (await resumed(a))) return a;
    if (ctx !== a || mine !== turn) return null; // มีการแตะที่กำลังปลุกอยู่ = ให้รอบนั้นตัดสิน
    if (ranOnce || a.state === "closed") {
      const b = renew();
      if (b && (await resumed(b))) return b;
      stuck = true;
    }
    return null;
  })().then((r) => {
    if (r) ranOnce = true;
    if (mine === turn) waking = null;
    return r;
  });
  return waking;
}

/** เรียกตอนเริ่มแอป: ทุกการแตะ + ทุกครั้งที่กลับมาหน้าแอป = ปลุกเสียงถ้าไม่ได้ running (running อยู่ = ไม่ทำอะไร) */
let armed = false;
export function unlockAudio() {
  if (typeof window === "undefined" || armed) return;
  armed = true;
  const tap = () => void ((!ctx || ctx.state !== "running") && wakeAudio(true));
  // Safari: pointerdown ของนิ้วยังไม่นับเป็นการแตะ (นับตอนยกนิ้ว) → ฟังทั้งสองจังหวะ
  for (const e of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) window.addEventListener(e, tap, { passive: true, capture: true });
  const back = () => void (ctx && document.visibilityState === "visible" && wakeAudio());
  document.addEventListener("visibilitychange", back);
  window.addEventListener("pageshow", back);
}

/** เสียงที่ค้างรอปลุก: หยุดเรียกไปแล้ว หรือช้าเกินนี้ = ไม่เล่นย้อนหลัง */
let epoch = 0;
const LATE_MS = 1000;
function tone(freqs: number[], ms: number, gain = 0.18) {
  const a = audio();
  if (a?.state === "running") return play(a, freqs, ms, gain);
  const [e, t] = [epoch, Date.now()];
  void wakeAudio().then((b) => b && e === epoch && Date.now() - t <= LATE_MS && play(b, freqs, ms, gain));
}

function play(a: AudioContext, freqs: number[], ms: number, gain: number) {
  const g = a.createGain();
  g.gain.setValueAtTime(0, a.currentTime);
  g.gain.linearRampToValueAtTime(gain, a.currentTime + 0.02);
  g.gain.setValueAtTime(gain, a.currentTime + ms / 1000 - 0.03);
  g.gain.linearRampToValueAtTime(0, a.currentTime + ms / 1000);
  g.connect(a.destination);
  for (const f of freqs) {
    const o = a.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    o.connect(g);
    o.start();
    o.stop(a.currentTime + ms / 1000 + 0.02);
    nodes.push({ stop: () => o.stop() });
  }
}

/** เสียงเรียกเข้าวนซ้ำ + สั่น (คนรับ) */
/**
 * ไตเติลกะพริบตอนสายเข้า (#call-ring-max ④ · คอม/แท็บเบื้องหลัง) — สลับ "📞 สายเข้าจาก …" กับไตเติลเดิมทุก 1 วิ
 * เบราว์เซอร์ไม่ยอมให้เว็บดึงหน้าต่างขึ้นมาหน้าสุดเอง → ไตเติลกะพริบ + แจ้งเตือนระบบ (push) แทน
 */
let flashTimer: ReturnType<typeof setInterval> | undefined;
let flashBase: string | null = null;
let flashText: string | null = null;
function startFlash(text: string) {
  if (typeof document === "undefined") return;
  stopFlash();
  flashBase = document.title;
  text = `📞 ${text}`;
  flashText = text;
  let on = false;
  const tick = () => {
    on = !on;
    if (!on && document.title !== flashText) flashBase = document.title; // แอปเปลี่ยนไตเติลระหว่างนั้น (เลขยังไม่อ่าน) = จำค่าใหม่
    document.title = on ? text : (flashBase ?? "");
  };
  tick();
  flashTimer = setInterval(tick, 1000);
}
function stopFlash() {
  clearInterval(flashTimer);
  flashTimer = undefined;
  if (flashBase !== null && typeof document !== "undefined" && document.title === flashText) document.title = flashBase;
  flashBase = flashText = null;
}

export function startRinging(flash?: string): boolean {
  stopRinging();
  if (flash) startFlash(flash);
  const p = ringPrefs();
  if (p.dnd) return false;
  const e = epoch;
  const play = () => {
    if (p.sound) {
      // ลายเรียกเข้าของเราเอง: 2 จังหวะสั้น (A5+E6) แล้วเงียบ
      tone([880, 1318.5], 350);
      setTimeout(() => e === epoch && tone([880, 1318.5], 350), 500); // วางไปแล้ว = ไม่ดังตามหลัง
    }
    navigator.vibrate?.([400, 200, 400]);
  };
  play();
  timer = setInterval(play, 2200);
  return true;
}

/** เสียงรอสาย (คนโทร): 425 Hz 1 วิ เงียบ 3 วิ */
export function startRingback() {
  stopRinging();
  if (!ringPrefs().sound) return;
  const play = () => tone([425], 1000, 0.08);
  play();
  timer = setInterval(play, 4000);
}

export function stopRinging() {
  epoch++;
  stopFlash();
  clearInterval(timer);
  timer = undefined;
  for (const n of nodes) {
    try {
      n.stop();
    } catch {
      // หยุดแล้ว
    }
  }
  nodes = [];
  navigator.vibrate?.(0);
}

/** #call-record: เสียงสั้นตอนเริ่ม/หยุดบันทึก (ทั้งสองฝั่ง) — ไม่ขึ้นกับตั้งค่าเสียงเรียกเข้า เพราะเป็นการบอกว่ากำลังถูกบันทึก */
export function recBeep(on: boolean) {
  tone(on ? [880] : [440], 260);
}

/** ข้อความเข้าห้องอื่นตอนเปิดแอป (#arena-call-push): "ติ๊ง" สั้น 2 โน้ต · ห้ามรบกวน/ปิดเสียงข้อความ = เงียบ · ไม่เกิน 1 ครั้ง/2 วิ */
let lastBlip = 0;
export function messageBlip() {
  const p = ringPrefs();
  if (p.dnd || !p.msg || timer) return; // กำลังมีเสียงเรียกเข้า = ไม่ทับ
  const now = Date.now();
  if (now - lastBlip < 2000) return;
  lastBlip = now;
  (globalThis as { __blips?: number }).__blips = ((globalThis as { __blips?: number }).__blips ?? 0) + 1; // ให้ E2E นับ
  tone([1046.5], 90, 0.12);
  setTimeout(() => tone([1568], 120, 0.12), 110);
}
