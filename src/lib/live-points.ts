/** #live-location: จุดล่าสุดของการ์ดแชร์สดในห้องที่เปิดอยู่ — หน่วยความจำเท่านั้น (ไม่ลง IndexedDB/แคช) */
import type { LivePoint } from "@/realtime/protocol";

export interface Seen extends LivePoint {
  /** performance.now() ตอนได้รับ */
  got: number;
}
let map = new Map<string, Seen>();
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
export const subscribePoints = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn));
export const pointOf = (id: string): Seen | null => map.get(id) ?? null;
export function resetPoints(list: LivePoint[] = []) {
  if (!list.length && !map.size) return;
  map = new Map(list.map((p) => [p.id, { ...p, got: performance.now() }]));
  tell();
}
export function putPoint(p: LivePoint) {
  map.set(p.id, { ...p, got: performance.now() });
  tell();
}
export function dropPoint(id: string) {
  if (map.delete(id)) tell();
}
