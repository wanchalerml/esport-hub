/**
 * #android-share-fallback: หน้าแชร์ (ภาพหน้าจอจากเมนูแชร์ของ Android) ต้องรู้ว่า "กำลังโทรอยู่ห้องไหน"
 * ① ถามหน้าต่างที่โทรอยู่ตรง ๆ ผ่าน BroadcastChannel (origin เดียวกันเท่านั้น · ไม่ออกนอกเครื่อง)
 * ② ไม่มีใครตอบ (หน้าต่างสายถูกแทนที่) = ใช้ห้องที่โทรล่าสุดใน 15 นาที (localStorage · มีแค่ room id + เวลา)
 * ไม่ดู user-agent (#android-share-fallback ⑦)
 */
const CHANNEL = "arena-call";
const KEY = "arena-last-call";
export const LAST_CALL_MS = 15 * 60_000;

type Ping = { t: "who" } | { t: "here"; room: string };

let answer: ((e: MessageEvent<Ping>) => void) | null = null;
let chan: BroadcastChannel | null = null;

/** หน้าต่างที่กำลังโทร: ตอบคำถาม + จำห้องไว้ · room = null เมื่อวางสาย */
export function markCall(room: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (room) localStorage.setItem(KEY, JSON.stringify({ room, at: Date.now() }));
    else {
      const last = readLast();
      // จบสาย: ยังจำไว้ (เผื่อแชร์หลังสายหลุด) แต่นับเวลาจากตอนจบ
      if (last) localStorage.setItem(KEY, JSON.stringify({ room: last.room, at: Date.now() }));
    }
  } catch {
    // โหมดส่วนตัว = ข้าม
  }
  if (typeof BroadcastChannel === "undefined") return;
  if (chan && answer) chan.removeEventListener("message", answer);
  answer = null;
  if (!room) {
    chan?.close();
    chan = null;
    return;
  }
  chan ??= new BroadcastChannel(CHANNEL);
  answer = (e) => {
    if (e.data?.t === "who") chan?.postMessage({ t: "here", room } satisfies Ping);
  };
  chan.addEventListener("message", answer);
}

function readLast(): { room: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { room?: unknown; at?: unknown } | null;
    return v && typeof v.room === "string" && typeof v.at === "number" ? { room: v.room, at: v.at } : null;
  } catch {
    return null;
  }
}

/** ห้องที่โทรอยู่ (live = มีหน้าต่างสายตอบจริง) หรือห้องที่เพิ่งโทร · ไม่มี = null */
export async function findCallRoom(waitMs = 400): Promise<{ room: string; live: boolean } | null> {
  if (typeof BroadcastChannel !== "undefined") {
    const c = new BroadcastChannel(CHANNEL);
    const live = await new Promise<string | null>((done) => {
      const t = setTimeout(() => done(null), waitMs);
      c.onmessage = (e: MessageEvent<Ping>) => {
        if (e.data?.t === "here") {
          clearTimeout(t);
          done(e.data.room);
        }
      };
      c.postMessage({ t: "who" } satisfies Ping);
    });
    c.close();
    if (live) return { room: live, live: true };
  }
  const last = readLast();
  return last && Date.now() - last.at < LAST_CALL_MS ? { room: last.room, live: false } : null;
}
