/**
 * #chat-composer-plus: แผนที่เล็กของการ์ดตำแหน่ง = ภาพ tile ฟรีจาก OpenStreetMap ผ่านเซิร์ฟเวอร์เรา (ไม่มี API เสียเงิน)
 * เบราว์เซอร์ไม่ต่อ OSM ตรง (ไม่ส่ง IP/พิกัดผู้ใช้ไปบุคคลที่สาม · CSP img-src 'self' เหมือนเดิม) · แคชที่ edge 30 วัน
 * ตามนโยบาย tile.openstreetmap.org: User-Agent ระบุแอป + แคช + เครดิต © OpenStreetMap บนการ์ด
 * (maps.rrevx.com ของ Ride เป็น vector PMTiles + CORS ยังไม่รวม arena.aaiixz.com → ไม่ใช้รอบนี้)
 */
import { invalid } from "../errors";

export const TILE_MIN_Z = 3;
export const TILE_MAX_Z = 18;
const UPSTREAM = "https://tile.openstreetmap.org";
const UA = "AaiixZArena/1.0 (+https://arena.aaiixz.com; chat location card)";
const MAX_AGE = 30 * 24 * 3600;

export function tilePath(z: string, x: string, y: string): { z: number; x: number; y: number } {
  const [Z, X, Y] = [z, x, y.replace(/\.png$/, "")].map((v) => (/^\d{1,7}$/.test(v) ? Number(v) : NaN));
  if (!Number.isInteger(Z) || Z < TILE_MIN_Z || Z > TILE_MAX_Z) throw invalid("invalid_tile");
  const n = 2 ** Z;
  if (!Number.isInteger(X) || !Number.isInteger(Y) || X >= n || Y >= n) throw invalid("invalid_tile");
  return { z: Z, x: X, y: Y };
}

export async function fetchTile(t: { z: number; x: number; y: number }, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = `${UPSTREAM}/${t.z}/${t.x}/${t.y}.png`;
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(url);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;
  const up = await fetcher(url, { headers: { "User-Agent": UA, Accept: "image/png" } }).catch(() => null);
  if (!up || !up.ok || !(up.headers.get("content-type") ?? "").startsWith("image/")) return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  const res = new Response(up.body, { headers: { "Content-Type": "image/png", "Cache-Control": `public, max-age=${MAX_AGE}, immutable`, "X-Content-Type-Options": "nosniff" } });
  if (cache) await cache.put(key, res.clone()).catch(() => {});
  return res;
}
