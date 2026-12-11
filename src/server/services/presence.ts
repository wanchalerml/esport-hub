/**
 * สถานะออนไลน์/เห็นล่าสุด + สายเข้าจากหน้าอื่น (#esport-call-offline · #presence-status)
 * - last_seen_at = แหล่งเดียวของ "ออนไลน์" (≤ 2 นาที) และ "เห็นล่าสุด" · เขียนเฉพาะตอนแอปอยู่บนจอ ≤ 1 ครั้ง/60 วิ/คน
 *   (UserHub DO รับ "here" จากแท็บที่เห็นอยู่ · เปิด socket ตอนหน้าเห็นอยู่)
 * - ใครเห็นได้ (presenceOf): ทั้งสองฝั่งแสดงสถานะ (ซ่อนของตัวเอง = ไม่เห็นของคนอื่น) + เป็นเพื่อนกัน + ไม่บล็อกกัน
 * - แสดงสถานะ = show_online = 1 และ (ผู้ใหญ่ หรือเลือกเปิดเอง) → ผู้เยาว์/ไม่รู้อายุ ค่าเริ่มซ่อน
 * - สายเข้า: DO เขียน call_invites ตอนเรียก ลบตอนจบ · หน้าอื่นในแอปถามได้ (เฉพาะสายของตัวเอง)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { SEEN_WRITE_MS } from "@/lib/presence";
import { avatarSql } from "./avatar-url";

export const SEEN_EVERY_MS = SEEN_WRITE_MS;

/** เขียนเห็นล่าสุด — WHERE กันเขียนซ้ำภายใน 60 วิ (UPDATE ที่ไม่ตรงเงื่อนไข = 0 แถวที่เขียน) */
export async function touchSeen(db: D1Database, uid: string, now = Date.now()) {
  await run(db, "UPDATE profiles SET last_seen_at = ?1 WHERE id = ?2 AND (last_seen_at IS NULL OR last_seen_at < ?1 - ?3)", now, uid, SEEN_EVERY_MS);
}

/** วันเกิดที่เกิดก่อนหรือเท่ากับวันนี้ = อายุ ≥ 18 (ผู้ใหญ่) */
function adultCutoff(now: number): string {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - 18);
  return d.toISOString().slice(0, 10);
}

/** เงื่อนไข SQL "แสดงสถานะออนไลน์" ของแถว profiles alias (cutoff = พารามิเตอร์วันเกิดผู้ใหญ่) */
export const showsOnlineSql = (a: string, cutoff: string) =>
  `(${a}.show_online = 1 AND (${a}.show_online_set = 1 OR (${a}.birth_date IS NOT NULL AND ${a}.birth_date <= ${cutoff})))`;

/** ผู้ใช้คนนี้แสดงสถานะออนไลน์ไหม (ค่าเริ่มผู้เยาว์ = ไม่) */
export async function showsOnline(db: D1Database, uid: string, now = Date.now()): Promise<boolean> {
  return !!(await first(db, `SELECT 1 AS x FROM profiles p WHERE p.id = ?1 AND ${showsOnlineSql("p", "?2")}`, uid, adultCutoff(now)));
}

/**
 * เห็นล่าสุดของคนที่ผู้ดูเห็นได้ (#presence-status) — คนที่เห็นไม่ได้ = ไม่อยู่ใน Map (ไม่ใช่ "ออฟไลน์")
 * ผู้ดูซ่อนของตัวเอง → Map ว่าง · ต้องเป็นเพื่อน · ไม่บล็อกกัน · อีกฝ่ายแสดงสถานะ
 */
export async function presenceOf(ctx: Ctx, ids: string[]): Promise<Map<string, number | null>> {
  const uid = requireUser(ctx);
  const want = [...new Set(ids)].filter((x) => x && x !== uid).slice(0, 200);
  const out = new Map<string, number | null>();
  if (!want.length) return out;
  const cutoff = adultCutoff(ctx.now());
  if (!(await showsOnline(ctx.db, uid, ctx.now()))) return out;
  const rows = await all<{ id: string; last_seen_at: number | null }>(
    ctx.db,
    `SELECT p.id, p.last_seen_at FROM json_each(?1) j JOIN profiles p ON p.id = j.value
     JOIN friendships f ON f.user_a = min(p.id, ?2) AND f.user_b = max(p.id, ?2)
     WHERE ${showsOnlineSql("p", "?3")} AND p.suspended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?2 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?2))`,
    JSON.stringify(want),
    uid,
    cutoff,
  );
  for (const r of rows) out.set(r.id, r.last_seen_at);
  return out;
}

/** เห็นล่าสุดของคู่สนทนา (undefined = เห็นไม่ได้ตามกฎข้างบน · null = ยังไม่เคยมี) */
export async function lastSeenOf(ctx: Ctx, uid: string): Promise<number | null | undefined> {
  const m = await presenceOf(ctx, [uid]);
  return m.has(uid) ? m.get(uid)! : undefined;
}

export async function incomingCalls(ctx: Ctx) {
  const uid = requireUser(ctx);
  return all<{ room: string; caller_id: string; call_id: string; video: number; name: string | null; avatar: string | null }>(
    ctx.db,
    `SELECT ci.room, ci.caller_id, ci.call_id, ci.video, coalesce(p.display_name, p.username) AS name, ${avatarSql()} AS avatar
     FROM call_invites ci JOIN profiles p ON p.id = ci.caller_id
     WHERE ci.callee_id = ? AND ci.expires_at > ?
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ci.callee_id AND b.blocked_id = ci.caller_id) OR (b.blocker_id = ci.caller_id AND b.blocked_id = ci.callee_id))
     LIMIT 3`,
    uid,
    ctx.now(),
  );
}

/** มีอุปกรณ์รับ push ไหม (บอกฝั่งโทรว่า "ส่งแจ้งเตือนแล้ว" หรือ "ยังไม่เปิดแจ้งเตือน") */
export async function hasPushDevice(db: D1Database, uid: string): Promise<boolean> {
  return !!(await first(db, "SELECT 1 AS x FROM push_subscriptions WHERE user_id = ? LIMIT 1", uid));
}
