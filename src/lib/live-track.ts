/** #live-location · #live-arrive: กติกาที่เครื่องคนแชร์ใช้ (ไม่แตะเบราว์เซอร์ → เทสตรงได้) */
import { ARRIVE_ACC_M, ARRIVE_M, LIVE_IDLE_MS, LIVE_MOVE_M, LIVE_MOVE_MS, type GeoPoint } from "@/realtime/protocol";

type LatLng = { lat: number; lng: number };

/** ระยะเป็นเมตร */
export function distM(a: LatLng, b: LatLng): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** ส่งจุดนี้ไหม: ขยับเกิน 20 ม. และห่างจากครั้งก่อน ≥ 15 วิ · ไม่ขยับ = ทุก 60 วิ */
export function shouldSend(last: { p: LatLng | null; at: number } | null, now: number, p: LatLng): boolean {
  if (!last) return true;
  const dt = now - last.at;
  if (dt >= LIVE_IDLE_MS || dt < 0) return true;
  return dt >= LIVE_MOVE_MS && (!last.p || distM(last.p, p) > LIVE_MOVE_M);
}

/** armed = เคยอยู่นอกรัศมีแล้ว (เริ่มแชร์ตอนอยู่ในรัศมี = ต้องออกไปก่อน) · hits = จำนวนครั้งติดกันที่อยู่ในรัศมี */
export interface Arrive {
  armed: boolean | null;
  hits: number;
  at: number;
}
export const arriveStart: Arrive = { armed: null, hits: 0, at: 0 };
/** ออกนอกรัศมีจริง = เกินขอบอีก 50 ม. (GPS แกว่งที่ขอบไม่นับ) */
const EXIT_M = ARRIVE_M + 50;
/** 2 ครั้งติดกันต้องห่างกันอย่างน้อยเท่านี้ (GPS ชุดเดียวกันส่งมาถี่ ๆ ไม่นับเป็น 2) */
const HIT_GAP_MS = 5_000;
export const arrived = (s: Arrive) => s.hits >= 2;

export function arriveStep(s: Arrive, p: GeoPoint, dest: LatLng, now: number): Arrive {
  if (p.acc > ARRIVE_ACC_M) return { ...s, hits: 0 }; // ไม่แม่นพอ = ไม่นับ และไม่ถือว่าติดกัน
  const d = distM(p, dest);
  const inside = d <= ARRIVE_M;
  if (s.armed === null) return { armed: !inside, hits: 0, at: 0 };
  if (!s.armed) return { armed: d > EXIT_M, hits: 0, at: 0 };
  if (!inside) return { armed: true, hits: 0, at: 0 };
  if (s.hits && now - s.at < HIT_GAP_MS) return s;
  return { armed: true, hits: s.hits + 1, at: now };
}
