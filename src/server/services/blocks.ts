import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { invalid } from "../errors";
import { disconnectFromRooms } from "./rooms";

export async function blockUser(ctx: Ctx, otherId: string) {
  const uid = requireUser(ctx);
  if (uid === otherId) throw invalid("cannot_block_self");
  await run(ctx.db, "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", uid, otherId, ctx.now());
  // บล็อก = เลิกเป็นเพื่อน + ยกเลิกคำขอที่ค้างทั้งสองทาง (#esport-friends)
  const [a, b] = uid < otherId ? [uid, otherId] : [otherId, uid];
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b),
    ctx.db
      .prepare("UPDATE friend_requests SET status = 'cancelled', decided_at = ? WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))")
      .bind(ctx.now(), uid, otherId, otherId, uid),
  ]);
  // ตัด WebSocket ของห้อง DM 1:1 เพื่อให้สิทธิ์ส่งถูกตรวจใหม่
  const t = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", [uid, otherId].sort().join(":"));
  if (t) await disconnectFromRooms(ctx, [`dm:${t.id}`], otherId);
}

export async function unblockUser(ctx: Ctx, otherId: string) {
  const uid = requireUser(ctx);
  await run(ctx.db, "DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?", uid, otherId);
}

/** เห็นเฉพาะคนที่ตัวเองบล็อก (ไม่บอกว่าใครบล็อกเรา) */
export async function listMyBlocks(ctx: Ctx) {
  const uid = requireUser(ctx);
  return all<{ blocked_id: string; created_at: number; username: string | null; display_name: string | null }>(
    ctx.db,
    `SELECT b.blocked_id, b.created_at, p.username, p.display_name
     FROM blocks b LEFT JOIN profiles p ON p.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
    uid,
  );
}
