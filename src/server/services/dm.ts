import { ADULT_AGE, ageCutoff, ageGroupOf, assertBirthDateKnown, canDm, canDmFromName, isBlockedBetween, isDmMember, requireActive, requireUser } from "../authz";
import { notifyUsers } from "../hub";
import type { Ctx } from "../ctx";
import { all, first, run, stmt, uuid } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { disconnectFromRooms } from "./rooms";
import { rememberDmRoom } from "./room-history";
import { assertDailyLimit } from "../safety/limits";
import { avatarSql } from "./avatar-url";

export const GROUP_DM_MAX = 10;

/** DM 1:1 — ไม่สร้างซ้ำ (pair_key unique) */
export async function startDm(ctx: Ctx, otherId: string): Promise<string> {
  const uid = await requireActive(ctx);
  const key = [uid, otherId].sort().join(":");
  const existing = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", key);
  // ห้องเดิมที่เป็นสมาชิกอยู่แล้ว เปิดได้ (ถ้าบล็อกกัน ห้องจะอ่านได้แต่ส่งไม่ได้)
  if (existing && (await isDmMember(ctx.db, existing.id, uid))) return existing.id;
  if (!(await canDm(ctx.db, uid, otherId, ctx.now()))) {
    // #arena-age-jit-ก: ทักคนแปลกหน้าครั้งแรกโดยยังไม่มีวันเกิด → ถามวันเกิดก่อน (กรอกแล้วใช้กฎตามอายุจริง)
    await assertBirthDateKnown(ctx.db, uid);
    throw forbidden("dm_not_allowed");
  }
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

/**
 * #name-tap-dm: ปลายทางเมื่อแตะชื่อ/รูปผู้ส่ง — ไม่สร้างห้อง (ห้องใหม่สร้างตอนส่งข้อความแรกผ่าน startDm)
 * - ตัวเอง → self (ไม่ทำอะไร) · บล็อกกัน → profile
 * - มีห้อง 1:1 เดิมที่เป็นสมาชิก + canDm ยังผ่าน → room
 * - ไม่มีห้อง: ผ่าน canDmFromName → draft · ไม่ผ่าน (ปิดรับ DM / เด็กกับคนที่ไม่ใช่เพื่อน) → profile (+ ปุ่มเพิ่มเพื่อน)
 */
export type NameTapTarget = { kind: "self" } | { kind: "room"; id: string } | { kind: "draft" } | { kind: "profile" };
export async function nameTapTarget(ctx: Ctx, otherId: string): Promise<NameTapTarget> {
  const uid = await requireActive(ctx);
  if (otherId === uid) return { kind: "self" };
  if (!(await first(ctx.db, "SELECT 1 AS x FROM profiles WHERE id = ?", otherId))) throw notFound();
  if (await isBlockedBetween(ctx.db, uid, otherId)) return { kind: "profile" };
  const existing = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", [uid, otherId].sort().join(":"));
  // ห้องเดิมเปิดได้เฉพาะเมื่อยังส่งถึงกันได้ (เช่น ห้องเก่าของผู้เยาว์ที่ไม่ใช่เพื่อนแล้ว → โปรไฟล์ + ปุ่มขอเป็นเพื่อน · #chat-pr-sweep-review)
  if (existing && (await isDmMember(ctx.db, existing.id, uid)) && (await canDm(ctx.db, uid, otherId, ctx.now()))) return { kind: "room", id: existing.id };
  return (await canDmFromName(ctx.db, uid, otherId, ctx.now())) ? { kind: "draft" } : { kind: "profile" };
}

/** กลุ่ม DM สูงสุด 10 คน (รวมผู้สร้าง) · ผู้สร้างต้อง DM ทุกคนได้ · id กำหนดเองได้เฉพาะจาก service (#server-to-group) */
export async function createGroupDm(ctx: Ctx, userIds: string[], name?: string | null, id = uuid()): Promise<string> {
  const uid = await requireActive(ctx);
  const others = [...new Set(userIds)].filter((x) => x !== uid);
  if (others.length < 2 || others.length > GROUP_DM_MAX - 1) throw invalid("group_size_invalid");
  if (name && (name.length < 1 || name.length > 60)) throw invalid("invalid_name");
  for (const o of others) {
    if (!(await canDm(ctx.db, uid, o, ctx.now()))) throw forbidden("dm_not_allowed");
  }
  await assertGroupSafe(ctx, [uid], others);
  await assertDailyLimit(ctx, uid, "group_dms");
  const now = ctx.now();
  await ctx.db.batch([
    stmt(ctx.db, "INSERT INTO dm_threads (id, is_group, name, created_by, created_at) VALUES (?, 1, ?, ?, ?)", id, name ?? null, uid, now),
    ...[uid, ...others].map((u) => stmt(ctx.db, "INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, ?)", id, u, now)),
  ]);
  await notifyUsers(ctx.env, others, { t: "rooms" }).catch(() => 0); // กลุ่มใหม่ขึ้นในรายการแชทของทุกคนทันที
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
  await ctx.db.batch([rememberDmRoom(ctx, threadId, uid), ctx.db.prepare("DELETE FROM dm_members WHERE thread_id = ? AND user_id = ?").bind(threadId, uid), ctx.db.prepare("DELETE FROM chat_pins WHERE user_id = ? AND room = ?").bind(uid, `dm:${threadId}`)]);
  await disconnectFromRooms(ctx, [`dm:${threadId}`], uid);
}

/**
 * กลุ่มที่มีผู้เยาว์ (#esport-group-chat): ทุกคู่ที่มีผู้เยาว์อยู่ด้วยต้อง DM ถึงกันได้ (เพื่อน/เซิร์ฟเวอร์เดียวกัน)
 * = ผู้เยาว์ไม่ถูกจับเข้ากลุ่มกับคนแปลกหน้า และคนแปลกหน้าไม่ถูกเพิ่มเข้ากลุ่มที่มีผู้เยาว์
 */
async function assertGroupSafe(ctx: Ctx, existing: string[], newcomers: string[]) {
  const ids = [...existing, ...newcomers];
  const rows = await all<{ id: string; birth_date: string | null }>(
    ctx.db,
    `SELECT id, birth_date FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  const minor = new Map(rows.map((r) => [r.id, ageGroupOf(r.birth_date, ctx.now()) !== "adult"]));
  for (const n of newcomers) {
    for (const m of ids) {
      if (m === n) continue;
      if ((minor.get(n) ?? true) || (minor.get(m) ?? true)) {
        if (!(await canDm(ctx.db, n, m, ctx.now())) && !(await canDm(ctx.db, m, n, ctx.now()))) throw forbidden("group_minor_protected");
      }
    }
  }
}

/** #party-post: กลุ่มจากโพสต์ "ไปด้วยกัน" (นัดเจอตัวจริง) เพิ่มได้เฉพาะผู้ใหญ่ที่ยืนยันอายุแล้ว · ตอบแบบเดียวกับเพิ่มไม่ได้ทั่วไป */
async function assertMeetAdults(ctx: Ctx, threadId: string, add: string[]) {
  const bad = await first(
    ctx.db,
    `SELECT 1 AS x FROM post_parties y CROSS JOIN json_each(?2) j CROSS JOIN profiles p ON p.id = j.value
     WHERE y.thread_id = ?1 AND y.kind = 'meet' AND NOT coalesce(p.birth_date <= ?3, 0)`,
    threadId, JSON.stringify(add), ageCutoff(ADULT_AGE, ctx.now()),
  );
  if (bad) throw forbidden("dm_not_allowed");
}

export interface GroupMember {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_creator: boolean;
}

/** สมาชิกกลุ่ม (เห็นได้เฉพาะสมาชิก) */
export async function groupMembers(ctx: Ctx, threadId: string): Promise<{ name: string | null; creator: string; members: GroupMember[] }> {
  const uid = await requireActive(ctx);
  const t = await first<{ is_group: number; name: string | null; created_by: string }>(ctx.db, "SELECT is_group, name, created_by FROM dm_threads WHERE id = ?", threadId);
  if (!t || !(await isDmMember(ctx.db, threadId, uid))) throw notFound();
  if (t.is_group !== 1) throw invalid("not_a_group");
  const rows = await all<Omit<GroupMember, "is_creator">>(
    ctx.db,
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url FROM dm_members m JOIN profiles p ON p.id = m.user_id
     WHERE m.thread_id = ? ORDER BY m.joined_at`,
    threadId,
  );
  return { name: t.name, creator: t.created_by, members: rows.map((r) => ({ ...r, is_creator: r.id === t.created_by })) };
}

/** เพิ่มคนเข้ากลุ่ม: สมาชิกคนไหนก็เพิ่มได้ · ต้อง DM ถึงคนที่เพิ่มได้ · รวม ≤ 10 · กฎผู้เยาว์ */
export async function addGroupMembers(ctx: Ctx, threadId: string, userIds: string[]): Promise<number> {
  const uid = await requireActive(ctx);
  const t = await first<{ is_group: number }>(ctx.db, "SELECT is_group FROM dm_threads WHERE id = ?", threadId);
  if (!t || !(await isDmMember(ctx.db, threadId, uid))) throw notFound();
  if (t.is_group !== 1) throw invalid("not_a_group");
  const current = (await all<{ user_id: string }>(ctx.db, "SELECT user_id FROM dm_members WHERE thread_id = ?", threadId)).map((r) => r.user_id);
  const add = [...new Set(userIds)].filter((x) => !current.includes(x));
  if (add.length === 0) return 0;
  if (current.length + add.length > GROUP_DM_MAX) throw invalid("group_full");
  for (const o of add) {
    if (!(await canDm(ctx.db, uid, o, ctx.now()))) throw forbidden("dm_not_allowed");
  }
  await assertGroupSafe(ctx, current, add);
  await assertMeetAdults(ctx, threadId, add);
  const now = ctx.now();
  await ctx.db.batch(add.map((u) => stmt(ctx.db, "INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", threadId, u, now)));
  await notifyUsers(ctx.env, add, { t: "rooms" }).catch(() => 0);
  return add.length;
}

/** คนสร้างกลุ่มเอาสมาชิกออกได้ (บันทึก room_history ให้คนที่ถูกเอาออก · ตัด socket) */
export async function removeGroupMember(ctx: Ctx, threadId: string, userId: string) {
  const uid = await requireActive(ctx);
  const t = await first<{ is_group: number; created_by: string }>(ctx.db, "SELECT is_group, created_by FROM dm_threads WHERE id = ?", threadId);
  if (!t || !(await isDmMember(ctx.db, threadId, uid))) throw notFound();
  if (t.is_group !== 1) throw invalid("not_a_group");
  if (t.created_by !== uid || userId === uid) throw forbidden("group_creator_only");
  await ctx.db.batch([rememberDmRoom(ctx, threadId, userId), ctx.db.prepare("DELETE FROM dm_members WHERE thread_id = ? AND user_id = ?").bind(threadId, userId), ctx.db.prepare("DELETE FROM chat_pins WHERE user_id = ? AND room = ?").bind(userId, `dm:${threadId}`)]);
  await disconnectFromRooms(ctx, [`dm:${threadId}`], userId);
  await notifyUsers(ctx.env, [userId], { t: "rooms" }).catch(() => 0);
}
