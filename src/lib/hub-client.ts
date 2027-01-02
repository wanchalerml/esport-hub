"use client";
/**
 * WebSocket เส้นเดียวต่อแท็บ (#esport-realtime) — ทุกหน้าในแอปฟัง event เดียวกัน
 * - หลุด = ต่อใหม่เอง (backoff 1→30 วิ) · กลับมาที่แอป/เน็ตกลับ = ต่อทันที + sync ส่วนที่พลาดด้วย seq
 * - ping ทุก 25 วิ (server ตอบเองไม่ปลุก DO) · ซ่อนแอป > 60 วิ = ปิด (ประหยัด) · กลับมาเปิดใหม่
 * - ไม่ได้ล็อกอิน (401/403) = เลิกต่อ · พลาดเยอะเกิน = event "resync" ให้หน้าโหลดข้อมูลใหม่
 */
import type { Badge, HubEvent, HubLive, HubPulse, HubServerMsg } from "@/realtime/user-hub";
import { messageBlip } from "./ring";
import { withBase } from "@/lib/base-path";

/** ข้อความเข้าห้องอื่นตอนเปิดแอปอยู่ = เสียงสั้น (#arena-call-push) · ห้องที่เปิดอยู่/ข้อความตัวเอง/ห้องปิดเสียง (count=false) ไม่ดัง */
function blip(ev: HubEvent) {
  if (ev.t !== "chat" || ev.mine || !ev.count || document.visibilityState !== "visible") return;
  if (location.pathname === withBase(`/c/${encodeURIComponent(ev.room)}`)) return;
  messageBlip();
}

type Listener = (ev: HubEvent | HubPulse | { t: "resync" } | { t: "status"; connected: boolean } | { t: "badge"; badge: Badge } | { t: "live"; live: HubLive | null }) => void;
let badge: Badge = { total: 0, rooms: {} };
function setBadge(b: Badge | undefined) {
  if (!b) return;
  badge = b;
  emit({ t: "badge", badge: b });
}
export const currentBadge = () => badge;

const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let seq = 0;
let delay = 1000;
let retry: ReturnType<typeof setTimeout> | undefined;
let pinger: ReturnType<typeof setInterval> | undefined;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let stopped = false;
let connected = false;

const emit: Listener = (e) => {
  for (const l of listeners) {
    try {
      l(e);
    } catch {
      // ผู้ฟังพังไม่กระทบคนอื่น
    }
  }
};

function setConnected(v: boolean) {
  if (connected === v) return;
  connected = v;
  emit({ t: "status", connected: v });
}

function open() {
  clearTimeout(retry);
  if (stopped || (ws && ws.readyState <= WebSocket.OPEN)) return;
  const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/chat/api/hub${document.visibilityState === "hidden" ? "?away=1" : ""}`);
  ws = s;
  s.onopen = () => {
    delay = 1000;
    clearInterval(pinger);
    pinger = setInterval(() => s.readyState === WebSocket.OPEN && s.send('{"t":"ping"}'), 25_000);
  };
  s.onmessage = (e) => {
    let m: HubServerMsg;
    try {
      m = JSON.parse(e.data as string) as HubServerMsg;
    } catch {
      return;
    }
    if (m.t === "hello") {
      setConnected(true);
      setBadge(m.badge);
      // ต่อใหม่หลังหลุด: ขอ event ที่พลาด
      if (seq > 0 && m.seq > seq) s.send(JSON.stringify({ t: "sync", after: seq }));
      else if (seq === 0) seq = m.seq;
    } else if (m.t === "ev") {
      setBadge(m.badge);
      if (m.seq <= seq) return;
      seq = m.seq;
      blip(m.ev);
      emit(m.ev);
    } else if (m.t === "live") {
      emit({ t: "live", live: m.live });
    } else if (m.t === "pulse") {
      emit(m.ev);
    } else if (m.t === "sync") {
      setBadge(m.badge);
      if (m.full) emit({ t: "resync" });
      for (const x of m.events) {
        if (x.seq <= seq) continue;
        seq = x.seq;
        emit(x.ev);
      }
      seq = Math.max(seq, m.seq);
    }
  };
  s.onclose = (e) => {
    if (ws === s) ws = null;
    clearInterval(pinger);
    setConnected(false);
    if (e.code === 4003 || stopped) return;
    if (document.visibilityState === "hidden") return; // ต่อเมื่อกลับมาที่แอป
    retry = setTimeout(open, delay);
    delay = Math.min(delay * 2, 30_000);
  };
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  // ตรวจก่อนว่าล็อกอินไหม (WebSocket บอกสถานะ 401 ไม่ได้)
  fetch("/chat/api/auth/session", { cache: "no-store" })
    .then((r) => r.json() as Promise<{ user?: unknown; userId?: unknown }>)
    .then((s) => {
      if (!s || (!s.user && !s.userId)) {
        stopped = true;
        return;
      }
      open();
    })
    .catch(() => open());
  const wake = () => {
    clearTimeout(sleepTimer);
    const hidden = document.visibilityState === "hidden";
    // #arena-call-push: จอดับ/สลับแอป = บอก server ทันที → สายเข้า/ข้อความไปทาง push
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "vis", hidden }));
    if (hidden) {
      sleepTimer = setTimeout(() => ws?.close(1000, "background"), 60_000);
      return;
    }
    delay = 1000;
    if (!ws || ws.readyState > WebSocket.OPEN) open();
    else if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ping"}');
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("pageshow", wake);
}

/** ฟัง event ทุกหน้า · คืนฟังก์ชันเลิกฟัง */
export function onHub(l: Listener): () => void {
  start();
  return listenHub(l);
}

/** ให้เส้นเปิดอยู่ (ไม่ทำอะไรถ้าเปิดแล้ว) */
export const startHub = start;

/** ฟังอย่างเดียว ไม่เปิดเส้นเอง — สำหรับของใน layout ที่ขึ้นก่อนเนื้อหน้า (เปิดก่อนหน้าพร้อมฟัง = หน้าพลาดข้อความแรก) */
export function listenHub(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** #live-location: ส่งทางเส้นนี้เมื่อไม่ได้เปิดห้องอยู่ · false = ยังไม่ต่อ */
export function sendHub(m: object): boolean {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(m));
  return true;
}

export const hubConnected = () => connected;
