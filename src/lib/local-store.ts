/**
 * ข้อมูลในเครื่อง (#esport-instant) — IndexedDB แยกตามผู้ใช้ · ข้อความล่าสุดต่อห้อง + คิวส่งตอนออฟไลน์
 * กติกา PDPA: key ขึ้นต้นด้วย user id · ออกจากระบบ/ถูกแบน/ลบบัญชี = ลบทั้งฐาน (wipeLocal)
 * ไม่เก็บไฟล์แนบ/เสียง (เก็บแค่ข้อมูลข้อความ) · ข้อความเกิน 90 วันไม่แสดง/ไม่เก็บ · เพดานขนาดต่อห้อง + จำนวนห้อง
 */
import type { ReplyPreview } from "@/realtime/protocol";

const DB = "arena-local";
const STORE = "kv";
export const LOCAL_MAX_MSGS = 60; // ต่อห้อง
export const LOCAL_MAX_ROOMS = 30;
export const LOCAL_MAX_AGE_MS = 90 * 24 * 3600_000;

let dbp: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  dbp ??= new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => {
        r.result.onversionchange = () => {
          r.result.close();
          dbp = null;
        };
        resolve(r.result);
      };
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

function req<T>(fn: (s: IDBObjectStore) => IDBRequest, mode: IDBTransactionMode = "readonly"): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const r = fn(db.transaction(STORE, mode).objectStore(STORE));
          r.onsuccess = () => resolve(r.result as T);
          r.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export const localGet = <T>(key: string) => req<T>((s) => s.get(key));
export const localSet = (key: string, val: unknown) => req((s) => s.put(val, key), "readwrite");
export const localDel = (key: string) => req((s) => s.delete(key), "readwrite");

type Stamped = { created_at: number };
type RoomCache<M> = { at: number; msgs: M[] };

/** ข้อความล่าสุดของห้องจากเครื่อง (ตัดที่เกิน 90 วัน) */
export async function loadRoom<M extends Stamped>(me: string, room: string): Promise<M[] | null> {
  const v = await localGet<RoomCache<M>>(`m:${me}:${room}`);
  if (!v || !Array.isArray(v.msgs)) return null;
  const min = Date.now() - LOCAL_MAX_AGE_MS;
  return v.msgs.filter((m) => m.created_at >= min);
}

/** เก็บข้อความล่าสุดของห้อง (แทนที่ทั้งชุด = ข้อความที่ถูกลบ/ซ่อนตาม server หายจากเครื่องด้วย) */
export async function saveRoom<M extends Stamped>(me: string, room: string, msgs: M[]) {
  const min = Date.now() - LOCAL_MAX_AGE_MS;
  const keep = msgs.filter((m) => m.created_at >= min).slice(-LOCAL_MAX_MSGS);
  await localSet(`m:${me}:${room}`, { at: Date.now(), msgs: keep } satisfies RoomCache<M>);
  // จำนวนห้อง: เก็บรายการล่าสุด ลบห้องเก่าสุดเมื่อเกิน
  const idx = (await localGet<string[]>(`rooms:${me}`)) ?? [];
  const next = [room, ...idx.filter((r) => r !== room)];
  for (const old of next.slice(LOCAL_MAX_ROOMS)) await localDel(`m:${me}:${old}`);
  await localSet(`rooms:${me}`, next.slice(0, LOCAL_MAX_ROOMS));
}

/** reply = ตัวอย่างของข้อความที่ตอบกลับ (#msg-reply) — ส่งจริงแค่ id */
export type Queued = { nonce: string; content: string; at: number; reply?: ReplyPreview };
export const loadQueue = async (me: string, room: string) => (await localGet<Queued[]>(`q:${me}:${room}`)) ?? [];
export const saveQueue = (me: string, room: string, q: Queued[]) => (q.length ? localSet(`q:${me}:${room}`, q) : localDel(`q:${me}:${room}`));

/** ล้างข้อมูลในเครื่องทั้งหมดของแอป (IndexedDB + หน้าที่ service worker เก็บ) — ออกจากระบบ/เปลี่ยนผู้ใช้/ถูกแบน */
export async function wipeLocal() {
  try {
    localStorage.removeItem("arena-live"); // #live-location: จุดหมายที่เก็บในเครื่องระหว่างแชร์
  } catch {
    // ใช้ localStorage ไม่ได้
  }
  try {
    const db = await dbp;
    db?.close();
  } catch {
    // ไม่มีฐาน
  }
  dbp = null;
  await new Promise<void>((resolve) => {
    try {
      const r = indexedDB.deleteDatabase(DB);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
  await swWipe();
}

/** ล้างเฉพาะหน้าที่ service worker เก็บ (เช่น เปลี่ยนภาษา) */
export async function swWipe() {
  try {
    if ("caches" in globalThis) await Promise.all(["arena-pages", "arena-pages-v2"].map((k) => caches.delete(k))); // ชื่อเดียวกับ PAGES ใน sw.js (v1 = เครื่องที่ยังไม่อัปเดต SW)
    navigator.serviceWorker?.controller?.postMessage({ t: "wipe" });
  } catch {
    // ไม่มี SW
  }
}

/** เน็ตที่ควรโหลดล่วงหน้าได้: ไม่ประหยัดดาต้า + (Wi-Fi หรือไม่รู้ชนิดแต่เร็ว) */
export function canPreload(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection;
  if (!c) return true; // Safari/Firefox: ไม่รู้ = โหลดแค่หน้าโครง (เล็ก)
  if (c.saveData) return false;
  if (c.type) return c.type === "wifi" || c.type === "ethernet";
  return c.effectiveType === "4g";
}
