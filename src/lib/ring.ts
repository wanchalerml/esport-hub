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
export const ringPrefs = () => ({ sound: read(KEY_RING, true), dnd: read(KEY_DND, false) });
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
export function startRinging(): boolean {
  stopRinging();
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
