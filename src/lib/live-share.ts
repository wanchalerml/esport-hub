"use client";
/**
 * #live-location: การแชร์ของฉัน (ทุกหน้า) — สถานะมาจาก UserHub · เครื่องที่กดเริ่มเป็นคนอ่าน GPS ระหว่างที่หน้าเปิดอยู่
 * ในเครื่องเก็บแค่ id/เวลา/จุดหมาย (localStorage) และลบทันทีที่จบ · จุดหมายไม่ส่งออกจากเครื่องถ้าไม่เปิดให้เพื่อนเห็น
 */
import { api } from "./api";
import { listenHub, startHub, sendHub } from "./hub-client";
import { arrived, arriveStart, arriveStep, shouldSend, type Arrive } from "./live-track";
import type { GeoPoint } from "@/realtime/protocol";
import type { HubLive } from "@/realtime/user-hub";

const KEY = "arena-live";
interface Rec {
  id: string;
  room: string;
  name: string;
  until: number;
  dest?: { lat: number; lng: number };
  /** เวลาที่ส่งครั้งล่าสุดของทุกแท็บ */
  at?: number;
  armed?: boolean;
  /** กดหยุด / ถึงแล้ว แต่ยังส่งไม่ถึงเซิร์ฟเวอร์ → ลองซ้ำจนสำเร็จ */
  todo?: "stop" | "arrive";
}
export interface Share {
  id: string;
  room: string;
  name: string;
  /** performance.now() ตอนหมดเวลา (ไม่อิงนาฬิกาเครื่อง) */
  end: number;
  stopping: boolean;
  noGps: boolean;
}

let share: Share | null = null;
const subs = new Set<() => void>();
export const getShare = () => share;
export const subscribeShare = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn));
function set(s: Share | null) {
  share = s;
  for (const f of [...subs]) f();
}

function read(): Rec | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "null") as Rec | null;
    if (r && r.until < Date.now() - 15 * 60_000) return write(null);
    return r;
  } catch {
    return null;
  }
}
function write(r: Rec | null): null {
  try {
    if (r) localStorage.setItem(KEY, JSON.stringify(r));
    else localStorage.removeItem(KEY);
  } catch {
    // ใช้ localStorage ไม่ได้ = แชร์ได้เฉพาะแท็บนี้จนรีเฟรช
  }
  return null;
}

/** ห้องที่เปิดอยู่: ส่งจุดทาง socket ของห้อง (ไม่ปลุก DO เพิ่ม) */
let roomSend: { room: string; send: (m: { t: "live"; id: string; p: GeoPoint }) => boolean } | null = null;
export function setLiveSender(s: typeof roomSend) {
  roomSend = s;
}

function onLive(live: HubLive | null) {
  const r = read();
  // จบแล้วจากที่ไหนก็ตาม = ล้างของในเครื่อง (ยกเว้นข้อความ "ถึงแล้ว" ที่ยังส่งไม่สำเร็จ)
  if (r && r.id !== live?.id && r.todo !== "arrive") write(null);
  set(live ? { id: live.id, room: live.room, name: live.name, end: performance.now() + live.left, stopping: r?.id === live.id && r.todo === "stop", noGps: false } : null);
  track();
}

export async function startShare(room: string, input: { minutes: number; p: GeoPoint; dest: { lat: number; lng: number } | null; showDest: boolean }) {
  const r = await api<{ id: string; left: number; name: string }>(`/chat/api/rooms/${encodeURIComponent(room)}/live`, {
    method: "POST",
    body: JSON.stringify({ minutes: input.minutes, p: input.p, dest: input.dest && input.showDest ? input.dest : null, nonce: crypto.randomUUID() }),
  });
  write({ id: r.id, room, name: r.name, until: Date.now() + r.left, at: Date.now(), ...(input.dest ? { dest: input.dest } : {}) });
  lastP = input.p;
  arr = arriveStart;
  if (input.dest) arr = arriveStep(arr, input.p, input.dest, Date.now());
  set({ id: r.id, room, name: r.name, end: performance.now() + r.left, stopping: false, noGps: false });
  track();
}

/** หยุด: เลิกอ่านตำแหน่งทันที แล้วบอกเซิร์ฟเวอร์ (เน็ตหลุด = ลองซ้ำจนสำเร็จ) */
export function stopShare() {
  const s = share;
  if (!s) return;
  write({ id: s.id, room: s.room, name: s.name, until: Date.now() + s.end - performance.now(), todo: "stop" });
  set({ ...s, stopping: true });
  track();
  void flush();
}

let busy = false;
async function flush() {
  const r = read();
  if (!r?.todo || busy) return;
  busy = true;
  const path = `/chat/api/rooms/${encodeURIComponent(r.room)}/live/${r.id}`;
  try {
    await (r.todo === "stop" ? api(path, { method: "DELETE" }) : api(`${path}/arrive`, { method: "POST" }));
    if (read()?.id === r.id) write(null);
    if (share?.id === r.id) set(null);
  } catch (e) {
    // ถูกปฏิเสธแน่นอน (ไม่ใช่เน็ต/เซิร์ฟเวอร์ล่ม) = เซิร์ฟเวอร์จบให้แล้ว
    if (/^(room_forbidden|not_authenticated|invalid_live)$/.test(e instanceof Error ? e.message : "")) write(null);
  } finally {
    busy = false;
  }
}

// ───────── GPS (เฉพาะเครื่องที่เริ่ม และตอนหน้าเปิดอยู่) ─────────
let watch: number | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let lastP: GeoPoint | null = null;
let fixAt = 0;
let arr: Arrive = arriveStart;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
export const toPoint = (c: GeolocationCoordinates): GeoPoint => ({ lat: r5(c.latitude), lng: r5(c.longitude), acc: Math.max(1, Math.round(c.accuracy || 0)) });

function onFix(pos: GeolocationPosition) {
  const r = read();
  if (!share || !r || r.id !== share.id || r.todo || performance.now() >= share.end) return track();
  const now = Date.now();
  const p = toPoint(pos.coords);
  fixAt = now;
  if (share.noGps) set({ ...share, noGps: false });
  if (r.dest) {
    if (arr.armed === null && r.armed) arr = { armed: true, hits: 0, at: 0 }; // รีเฟรช/แท็บอื่น: เคยอยู่นอกรัศมีแล้ว
    arr = arriveStep(arr, p, r.dest, now);
    if (arr.armed && !r.armed) write({ ...r, armed: true });
    if (arrived(arr)) {
      write({ id: r.id, room: r.room, name: r.name, until: r.until, todo: "arrive" }); // ลบจุดหมายออกจากเครื่องทันที
      set(null);
      track();
      return void flush();
    }
  }
  if (!shouldSend(r.at ? { p: lastP, at: r.at } : null, now, p)) return;
  const msg = { t: "live" as const, id: r.id, p };
  if (!((roomSend?.room === r.room && roomSend.send(msg)) || sendHub(msg))) return; // ยังไม่ต่อ = รอจุดถัดไป
  lastP = p;
  write({ ...(read() ?? r), at: now });
}
const onErr = () => share && !share.noGps && set({ ...share, noGps: true });

/** เริ่ม/เลิกอ่าน GPS ให้ตรงกับสถานะตอนนี้ */
function track() {
  const r = read();
  const on = !!share && !!r && r.id === share.id && !r.todo && document.visibilityState === "visible" && "geolocation" in navigator;
  if (on && watch === null) watch = navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 });
  if (!on && watch !== null) {
    navigator.geolocation.clearWatch(watch);
    watch = null;
  }
  clearInterval(timer);
  timer = undefined;
  if (!share && !r) {
    lastP = null;
    arr = arriveStart;
    return;
  }
  timer = setInterval(() => {
    if (share && performance.now() >= share.end) {
      write(null);
      set(null);
      return track();
    }
    if (read()?.todo) void flush();
    // อยู่กับที่: เบราว์เซอร์ไม่ส่งจุดใหม่เอง → ขอจุดสดเองก่อนครบ 60 วิ
    else if (watch !== null && Date.now() - fixAt > 50_000) navigator.geolocation.getCurrentPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 20_000, timeout: 20_000 });
  }, 5_000);
}

/** LiveBar (layout) เรียกครั้งเดียวต่อหน้า */
export function runLiveShare(): () => void {
  const off = listenHub((e) => {
    if (e.t === "live") onLive(e.live);
  });
  // กำลังแชร์และหน้านี้ไม่ได้เปิดเส้นเอง → เปิดหลังเนื้อหน้าพร้อม
  let later: ReturnType<typeof setTimeout> | undefined;
  const need = () => {
    if (share) later ??= setTimeout(startHub, 2_000);
  };
  const offShare = subscribeShare(need);
  const wake = () => {
    track();
    void flush();
  };
  // เครื่องที่แชร์อยู่: แถบขึ้นทันทีที่เปิดหน้า ไม่รอต่อเซิร์ฟเวอร์ (ต่อแล้วใช้สถานะจริงของเซิร์ฟเวอร์)
  const r = read();
  if (!share && r && r.todo !== "arrive" && r.until > Date.now()) set({ id: r.id, room: r.room, name: r.name, end: performance.now() + r.until - Date.now(), stopping: r.todo === "stop", noGps: false });
  need();
  track();
  void flush();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("storage", wake);
  return () => {
    off();
    offShare();
    clearTimeout(later);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
    window.removeEventListener("storage", wake);
  };
}
