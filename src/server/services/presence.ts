/**
 * สถานะออนไลน์/เห็นล่าสุด + สายเข้าจากหน้าอื่น (#esport-call-offline)
 * - เห็นล่าสุด: อัปเดตเมื่อเปิดแชท ไม่เกินทุก 5 นาที/คน (ประหยัดโควตาเขียน D1) · เคารพ show_online (PR #20)
 * - สายเข้า: DO เขียน call_invites ตอนเรียก ลบตอนจบ · หน้าอื่นในแอปถามได้ (เฉพาะสายของตัวเอง)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { avatarSql } from "./avatar-url";

export const SEEN_EVERY_MS = 5 * 60_000;

export async function touchSeen(db: D1Database, uid: string, now = Date.now()) {
  await run(db, "UPDATE profiles SET last_seen_at = ?1 WHERE id = ?2 AND (last_seen_at IS NULL OR last_seen_at < ?1 - ?3)", now, uid, SEEN_EVERY_MS);
}

/** เห็นล่าสุดของคู่สนทนา (null = ไม่รู้ หรือเขาปิดการแสดงสถานะออนไลน์) */
export async function lastSeenOf(db: D1Database, uid: string): Promise<number | null> {
  const r = await first<{ last_seen_at: number | null; show_online: number }>(db, "SELECT last_seen_at, show_online FROM profiles WHERE id = ?", uid);
  return r && r.show_online !== 0 ? r.last_seen_at : null;
}

export async function incomingCalls(ctx: Ctx) {
  const uid = requireUser(ctx);
  // #avatar-all-pages: รูปผู้โทร = avatarSql (letter/google/upload) · แถวที่บล็อกกันถูกตัดทั้งแถวอยู่แล้ว
  return all<{ room: string; caller_id: string; call_id: string; video: number; name: string | null; avatar_url: string | null }>(
    ctx.db,
    `SELECT ci.room, ci.caller_id, ci.call_id, ci.video, coalesce(p.display_name, p.username) AS name, ${avatarSql("p")} AS avatar_url
     FROM call_invites ci JOIN profiles p ON p.id = ci.caller_id
     WHERE ci.callee_id = ? AND ci.expires_at > ?
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ci.callee_id AND b.blocked_id = ci.caller_id) OR (b.blocker_id = ci.caller_id AND b.blocked_id = ci.callee_id))
     LIMIT 3`,
    uid,
    ctx.now(),
  );
}

/**
 * #call-decline-path: ห้องของสายที่โทรหา "ตัวเอง" จาก callId (แอป Android ส่งมาแค่ callId)
 * เฉพาะแถวที่ callee = ผู้ใช้คนนี้ · ไม่พบ = null (ไม่ใช่สายของเรา / จบไปแล้ว / สายทดสอบ)
 */
export async function myInviteRoom(ctx: Ctx, callId: string): Promise<string | null> {
  const uid = requireUser(ctx);
  if (!callId) return null;
  const r = await first<{ room: string }>(ctx.db, "SELECT room FROM call_invites WHERE callee_id = ? AND call_id = ? LIMIT 1", uid, callId);
  return r?.room ?? null;
}

/** มีอุปกรณ์รับ push ไหม (บอกฝั่งโทรว่า "ส่งแจ้งเตือนแล้ว" หรือ "ยังไม่เปิดแจ้งเตือน") */
export async function hasPushDevice(db: D1Database, uid: string, ways: { web: boolean; fcm: boolean } = { web: true, fcm: false }): Promise<boolean> {
  // #call-push-fcm: แอป Android ลงทะเบียน token FCM แทน subscription web push
  const q = [ways.web && "SELECT 1 AS x FROM push_subscriptions WHERE user_id = ?1", ways.fcm && "SELECT 1 AS x FROM fcm_tokens WHERE user_id = ?1"].filter(Boolean);
  return q.length > 0 && !!(await first(db, `${q.join(" UNION ALL ")} LIMIT 1`, uid));
}
