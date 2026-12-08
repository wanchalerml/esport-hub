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

/** เรียกครั้งเดียวตอนเริ่มแอป: แตะครั้งแรก = ปลดล็อกเสียง */
export function unlockAudio() {
  if (typeof window === "undefined") return;
  const go = () => {
    const a = audio();
    void a?.resume().catch(() => {});
    window.removeEventListener("pointerdown", go);
    window.removeEventListener("keydown", go);
  };
  window.addEventListener("pointerdown", go, { once: false, passive: true });
  window.addEventListener("keydown", go);
}

function tone(freqs: number[], ms: number, gain = 0.18) {
  const a = audio();
  if (!a || a.state !== "running") return;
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
  const play = () => {
    if (p.sound) {
      // ลายเรียกเข้าของเราเอง: 2 จังหวะสั้น (A5+E6) แล้วเงียบ
      tone([880, 1318.5], 350);
      setTimeout(() => tone([880, 1318.5], 350), 500);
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
