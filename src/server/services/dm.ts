import { canDm, isDmMember, requireActive, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, stmt, uuid } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { disconnectFromRooms } from "./rooms";
import { rememberDmRoom } from "./room-history";

export const GROUP_DM_MAX = 10;

/** DM 1:1 — ไม่สร้างซ้ำ (pair_key unique) */
export async function startDm(ctx: Ctx, otherId: string): Promise<string> {
  const uid = await requireActive(ctx);
  const key = [uid, otherId].sort().join(":");
  const existing = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", key);
  // ห้องเดิมที่เป็นสมาชิกอยู่แล้ว เปิดได้ (ถ้าบล็อกกัน ห้องจะอ่านได้แต่ส่งไม่ได้)
  if (existing && (await isDmMember(ctx.db, existing.id, uid))) return existing.id;
  if (!(await canDm(ctx.db, uid, otherId, ctx.now()))) throw forbidden("dm_not_allowed");
  const id = uuid();
  const now = ctx.now();
  try {
    await ctx.db.batch([
      stmt(ctx.db, "INSERT INTO dm_threads (id, is_group, created_by, pair_key, created_at) VALUES (?, 0, ?, ?, ?)", id, uid, key, now),
      stmt(ctx.db, "INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, ?), (?, ?, ?)", id, uid, now, id, otherId, now),
    ]);
    return id;
  } catch {
    // อีกฝั่งสร้างพร้อมกัน
    const again = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", key);
    if (again) return again.id;
    throw invalid("dm_create_failed");
  }
}

/** กลุ่ม DM สูงสุด 10 คน (รวมผู้สร้าง) · ผู้สร้างต้อง DM ทุกคนได้ */
export async function createGroupDm(ctx: Ctx, userIds: string[], name?: string | null): Promise<string> {
  const uid = await requireActive(ctx);
  const others = [...new Set(userIds)].filter((x) => x !== uid);
  if (others.length < 2 || others.length > GROUP_DM_MAX - 1) throw invalid("group_size_invalid");
  if (name && (name.length < 1 || name.length > 60)) throw invalid("invalid_name");
  for (const o of others) {
    if (!(await canDm(ctx.db, uid, o, ctx.now()))) throw forbidden("dm_not_allowed");
  }
  const id = uuid();
  const now = ctx.now();
  await ctx.db.batch([
    stmt(ctx.db, "INSERT INTO dm_threads (id, is_group, name, created_by, created_at) VALUES (?, 1, ?, ?, ?)", id, name ?? null, uid, now),
    ...[uid, ...others].map((u) => stmt(ctx.db, "INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, ?)", id, u, now)),
  ]);
  return id;
}

export async function listMyDms(ctx: Ctx) {
  const uid = requireUser(ctx);
  return all<{ id: string; is_group: number; name: string | null; last_message_at: number | null; last_read_at: number | null; members: string }>(
    ctx.db,
    `SELECT t.id, t.is_group, t.name, t.last_message_at, r.last_read_at,
            (SELECT group_concat(p.id || '|' || coalesce(p.display_name, p.username, ''), ',')
               FROM dm_members x JOIN profiles p ON p.id = x.user_id WHERE x.thread_id = t.id) AS members
     FROM dm_threads t JOIN dm_members me ON me.thread_id = t.id AND me.user_id = ?1
     LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'dm:' || t.id
     ORDER BY coalesce(t.last_message_at, t.created_at) DESC`,
    uid,
  );
}

export async function renameGroupDm(ctx: Ctx, threadId: string, name: string | null) {
  const uid = requireUser(ctx);
  const t = await first<{ is_group: number }>(ctx.db, "SELECT is_group FROM dm_threads WHERE id = ?", threadId);
  if (!t || !(await isDmMember(ctx.db, threadId, uid))) throw notFound();
  if (t.is_group !== 1) throw invalid("not_a_group");
  if (name && name.length > 60) throw invalid("invalid_name");
  await run(ctx.db, "UPDATE dm_threads SET name = ? WHERE id = ?", name, threadId);
}

export async function leaveGroupDm(ctx: Ctx, threadId: string) {
  const uid = requireUser(ctx);
  const t = await first<{ is_group: number }>(ctx.db, "SELECT is_group FROM dm_threads WHERE id = ?", threadId);
  if (!t || t.is_group !== 1) throw invalid("not_a_group");
  await ctx.db.batch([rememberDmRoom(ctx, threadId, uid), ctx.db.prepare("DELETE FROM dm_members WHERE thread_id = ? AND user_id = ?").bind(threadId, uid)]);
  await disconnectFromRooms(ctx, [`dm:${threadId}`], uid);
}
