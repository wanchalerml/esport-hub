/**
 * #link-preview-yt (issue #273): ชื่อคลิป/ช่อง/ภาพปก YouTube ผ่านเซิร์ฟเวอร์เรา — เบราว์เซอร์ไม่ต่อ Google (ไม่ส่ง IP ผู้ใช้)
 * - ต้องล็อกอินและอยู่ในห้องนั้น · จำกัดอัตราต่อคน · ส่งออกเฉพาะรหัสคลิปที่ตรวจแล้ว ไม่ส่ง URL ของผู้ใช้
 * - oEmbed สาธารณะ (ฟรี ไม่มีคีย์) · เก็บแค่แคช edge ≤ 24 ชม. ไม่ลง D1/R2 · ดึงไม่ได้ = 404 → หน้าเว็บแสดงลิงก์ธรรมดา
 */
import { YT_ID } from "@/lib/youtube";
import { roomAccess } from "../authz";
import type { Ctx } from "../ctx";
import { AppError, forbidden, invalid, notFound, unauthenticated } from "../errors";
import { blockedHost, loadSafetyLists } from "../safety/filter";

const DAY = 24 * 3600;
const MISS = 10 * 60;
const TIMEOUT_MS = 4000;
const MAX_JSON = 20_000;
const MAX_COVER = 400_000;
/** การ์ด 1 ใบ = 2 คำขอ (ชื่อ + ปก) → 60 ใบ/นาที/คน */
export const YT_RATE = 120;
export interface ClipInfo { title: string; channel: string }

const hits = new Map<string, { at: number; n: number }>();
export const resetYtRate = () => hits.clear();
export function ytRateOk(uid: string, now = Date.now()): boolean {
  const h = hits.get(uid);
  if (!h || now - h.at >= 60_000) {
    if (hits.size > 5000) hits.clear(); // กันหน่วยความจำโต
    hits.set(uid, { at: now, n: 1 });
    return true;
  }
  return ++h.n <= YT_RATE;
}

/** ตรวจสิทธิ์ก่อนดึงทุกครั้ง (คนนอกห้อง/ไม่ล็อกอิน = ไม่เป็น proxy เปิด) */
export async function checkClip(ctx: Ctx, room: string, id: string): Promise<string> {
  if (!ctx.userId) throw unauthenticated();
  if (!YT_ID.test(id)) throw invalid("invalid_clip");
  if (!ytRateOk(ctx.userId)) throw new AppError("rate_limited", 429);
  if (!(await roomAccess(ctx.db, ctx.userId, room))) throw forbidden("room_forbidden");
  if (blockedHost("https://www.youtube.com/ https://youtu.be/", (await loadSafetyLists(ctx.db)).domains)) throw notFound();
  return id;
}

const edge = () => (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
/** อ่านไม่เกิน max ไบต์ (ต้นทางส่งเกิน = ทิ้ง) */
async function readCapped(r: Response, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(r.headers.get("content-length") ?? 0) > max || !r.body) return null;
  const out: Uint8Array[] = [];
  let n = 0;
  for (const rd = r.body.getReader(); ; ) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await rd.cancel().catch(() => {});
      return null;
    }
    out.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const c of out) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

/** ดึงจาก Google 1 ครั้ง แล้วแคชผล (สำเร็จ 24 ชม. · ไม่มีคลิป/ส่วนตัว 10 นาที · ต้นทางล่มชั่วคราว = ไม่แคช) */
async function cached(key: string, fetcher: typeof fetch, url: string, make: (r: Response) => Promise<Response | null>): Promise<Response> {
  const k = new Request(key);
  const hit = await edge()?.match(k).catch(() => undefined);
  if (hit) return hit;
  let out: Response | null = null;
  let gone = false;
  try {
    const up = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    gone = [400, 401, 403, 404].includes(up.status);
    if (up.status === 200) out = await make(up);
  } catch {
    /* หมดเวลา/ต่อไม่ได้ */
  }
  const res = out ?? new Response(null, { status: 404, headers: { "Cache-Control": gone ? `public, max-age=${MISS}` : "no-store" } });
  if (out || gone) await edge()?.put(k, res.clone()).catch(() => {});
  return res;
}

const CACHE = "https://link-preview.internal/yt";
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, n) : "");

export async function clipInfo(id: string, fetcher: typeof fetch = fetch): Promise<ClipInfo> {
  const r = await cached(`${CACHE}/${id}.json`, fetcher, `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, async (up) => {
    const raw = await readCapped(up, MAX_JSON);
    const j = raw ? (JSON.parse(new TextDecoder().decode(raw)) as { title?: unknown; author_name?: unknown }) : null;
    const info: ClipInfo = { title: clip(j?.title, 200), channel: clip(j?.author_name, 100) };
    return info.title ? new Response(JSON.stringify(info), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${DAY}` } }) : null;
  });
  if (!r.ok) throw notFound();
  return r.json();
}

export async function clipCover(id: string, fetcher: typeof fetch = fetch): Promise<Response> {
  const r = await cached(`${CACHE}/${id}.jpg`, fetcher, `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, async (up) => {
    if (up.headers.get("content-type")?.split(";")[0] !== "image/jpeg") return null;
    const raw = await readCapped(up, MAX_COVER);
    return raw && new Response(raw, { headers: { "Content-Type": "image/jpeg", "Cache-Control": `public, max-age=${DAY}` } });
  });
  if (!r.ok) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(r.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": `private, max-age=${DAY}`, "X-Content-Type-Options": "nosniff" } });
}
