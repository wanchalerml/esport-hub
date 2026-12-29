/**
 * #party-post (issue #226): โพสต์ชวนเข้าตี้ → กดเข้าร่วม = เข้ากลุ่มแชททันที
 * - คนในตี้ = สมาชิกกลุ่มแชทจริง (dm_members) ที่เดียว · รหัสกลุ่มจองไว้ตั้งแต่ตอนโพสต์
 * - ที่นั่ง/ปิดรับ/หมดเวลา/บล็อก/ผู้เยาว์ ตรวจในคำสั่ง SQL เดียวกับตอนเข้า (JOINABLE) → กดพร้อมกันกี่คนก็ไม่หลุด
 *   (ไม่ใช้ createGroupDm/addGroupMembers: ตัวนั้นต้อง 3 คนขึ้นไป และตรวจแยกจากตอนเขียน)
 * - เข้าไม่ได้เพราะบล็อกหรือกติกาผู้เยาว์ = ตอบ party_unavailable เหมือนกัน ไม่บอกเหตุผล
 */
import { ADULT_AGE, ageCutoff, ageGroupOf, assertBirthDateKnown, requireActive, visiblePosts } from "../authz";
import type { Ctx } from "../ctx";
import { first, run, stmt, uuid } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { blockedHost, loadSafetyLists, maskProfanity } from "../safety/filter";
import { notifyUsers } from "../hub";
import { timelineOn } from "./posts";

const DAY = 24 * 3600_000;
export const PARTY_TOPIC_MAX = 60;
export const PARTY_AHEAD = 7 * DAY;
/** ปิดรับเองหลังเวลาเริ่ม */
export const PARTY_OPEN_FOR = DAY;

export type PartyKind = "game" | "meet";
export interface PartyInput {
  kind: PartyKind;
  topic: string;
  starts_at: number;
  slots: number;
}
export interface Party extends PartyInput {
  joined: number;
  /** in = ฉันอยู่ในกลุ่มแล้ว · left = เคยอยู่แล้วออก/ถูกเอาออก */
  state: "open" | "full" | "closed" | "over" | "in" | "left";
  /** คนชวนปิดรับแล้ว (คนในตี้ยังเปิดแชทได้) */
  closed: boolean;
  /** ห้องแชทของตี้ (เฉพาะคนที่อยู่ในกลุ่ม) */
  room: string | null;
}

/** ตรวจ + กรองคำของที่ผู้ใช้กรอก · ไปด้วยกัน = คนชวนต้องยืนยันอายุแล้วและเป็นผู้ใหญ่ */
export async function parseParty(ctx: Ctx, uid: string, raw: unknown): Promise<PartyInput> {
  const p = (raw ?? {}) as Record<string, unknown>;
  if (p.kind !== "game" && p.kind !== "meet") throw invalid("invalid_party");
  const topic = String(p.topic ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const now = ctx.now();
  const starts_at = p.starts_at == null ? now : Number(p.starts_at);
  const slots = Number(p.slots);
  if (!topic || topic.length > PARTY_TOPIC_MAX || !Number.isInteger(slots) || slots < 2 || slots > 10) throw invalid("invalid_party");
  // เผื่อกรอกช้า/นาฬิกาเครื่องคลาด 10 นาที
  if (!Number.isInteger(starts_at) || starts_at < now - 600_000 || starts_at > now + PARTY_AHEAD + 600_000) throw invalid("invalid_party_time");
  if (p.kind === "meet") {
    await assertBirthDateKnown(ctx.db, uid);
    if ((await meetOption(ctx, uid)) !== "yes") throw forbidden("party_adults_only");
  }
  const lists = await loadSafetyLists(ctx.db);
  if (blockedHost(topic, lists.domains)) throw invalid("blocked_link");
  return { kind: p.kind, topic: maskProfanity(topic, lists.words).text.slice(0, PARTY_TOPIC_MAX), starts_at, slots };
}

/** ตัวเลือก "ไปด้วยกัน" ของฉัน: yes · ask = ยังไม่มีวันเกิด (ถามก่อน) · no = ผู้เยาว์ ไม่เห็นตัวเลือก */
export async function meetOption(ctx: Ctx, uid: string): Promise<"yes" | "ask" | "no"> {
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  const g = ageGroupOf(me?.birth_date ?? null, ctx.now());
  return g === "adult" ? "yes" : g === "unknown" ? "ask" : "no";
}

/** ต่อท้าย batch ของ createPost (โพสต์กับตี้เกิดพร้อมกันหรือไม่เกิดเลย) */
export const insertParty = (ctx: Ctx, postId: string, uid: string, p: PartyInput) =>
  stmt(
    ctx.db,
    `INSERT INTO post_parties (post_id, kind, topic, starts_at, slots, thread_id)
     SELECT id, ?3, ?4, ?5, ?6, ?7 FROM posts WHERE id = ?1 AND author_id = ?2 ON CONFLICT DO NOTHING`,
    postId, uid, p.kind, p.topic, p.starts_at, p.slots, uuid(),
  );

/** คอลัมน์ของตี้ใน SELECT ฟีด (y = post_parties · p = posts · ?2 = ผู้ดู) */
export const PARTY_COLS = `y.kind, y.topic, y.starts_at, y.slots, y.thread_id, y.closed_at,
  iif(y.post_id IS NULL, 0, (SELECT count(*) FROM dm_members m WHERE m.thread_id = y.thread_id)) AS people,
  iif(y.post_id IS NULL, 0, EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = y.thread_id AND m.user_id = ?2)) AS am_in,
  iif(y.post_id IS NULL, 0, EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = y.thread_id AND m.user_id = p.author_id)) AS host_in,
  iif(y.post_id IS NULL, 0, EXISTS (SELECT 1 FROM dm_threads t WHERE t.id = y.thread_id)) AS started,
  iif(y.post_id IS NULL, 0, EXISTS (SELECT 1 FROM room_history h WHERE h.user_id = ?2 AND h.room = 'dm:' || y.thread_id)) AS was_in`;
export interface PartyRow {
  kind: PartyKind | null;
  topic: string;
  starts_at: number;
  slots: number;
  thread_id: string;
  closed_at: number | null;
  people: number;
  am_in: number;
  host_in: number;
  started: number;
  was_in: number;
}
export function partyOf(r: PartyRow, now: number): Party | null {
  if (!r.kind) return null;
  const joined = r.started ? r.people : 1;
  const state = r.am_in
    ? "in"
    : r.closed_at || (r.started && !r.host_in)
      ? "closed"
      : now > r.starts_at + PARTY_OPEN_FOR
        ? "over"
        : r.was_in
          ? "left"
          : joined >= r.slots
            ? "full"
            : "open";
  return { kind: r.kind, topic: r.topic, starts_at: r.starts_at, slots: r.slots, joined: Math.min(joined, r.slots), state, closed: !!r.closed_at, room: r.am_in ? `dm:${r.thread_id}` : null };
}

/**
 * ผู้ใช้ ?2 เข้าตี้ของโพสต์ ?1 ได้ไหม ณ ตอนเขียน (?3 = ตอนนี้ · ?4 = เกิดไม่เกินวันนี้ = ผู้ใหญ่)
 * who = สมาชิกกลุ่มตอนนี้ · กลุ่มยังไม่เกิด = คนชวนคนเดียว
 * คู่ที่ฝั่งใดเป็นผู้เยาว์/ไม่รู้อายุ ต้องเป็นเพื่อนกันอยู่แล้ว · บล็อกกันกับคนใดก็ไม่ได้
 */
const JOINABLE = `FROM post_parties y CROSS JOIN posts p ON p.id = y.post_id CROSS JOIN profiles j ON j.id = ?2
  WHERE y.post_id = ?1 AND p.deleted_at IS NULL AND p.author_id <> ?2 AND y.closed_at IS NULL AND y.starts_at + ${PARTY_OPEN_FOR} >= ?3
    AND NOT EXISTS (SELECT 1 FROM room_history h WHERE h.user_id = ?2 AND h.room = 'dm:' || y.thread_id)
    AND (y.kind = 'game' OR coalesce(j.birth_date <= ?4, 0))
    AND (NOT EXISTS (SELECT 1 FROM dm_threads t WHERE t.id = y.thread_id)
         OR EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = y.thread_id AND m.user_id = p.author_id))
    AND max(1, (SELECT count(*) FROM dm_members m WHERE m.thread_id = y.thread_id)) < y.slots
    AND NOT EXISTS (
      SELECT 1 FROM (SELECT user_id FROM dm_members WHERE thread_id = y.thread_id UNION SELECT p.author_id) w JOIN profiles o ON o.id = w.user_id
      WHERE o.id <> ?2 AND (
        EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?2 AND b.blocked_id = o.id)
        OR EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = o.id AND b.blocked_id = ?2)
        OR (NOT (coalesce(j.birth_date <= ?4, 0) AND coalesce(o.birth_date <= ?4, 0))
            AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = min(?2, o.id) AND f.user_b = max(?2, o.id)))
      ))`;

async function visibleParty(ctx: Ctx, uid: string, postId: string) {
  if (!(await visiblePosts(ctx.db, uid, [postId], ctx.now())).has(postId)) throw notFound();
  const r = await first<PartyRow & { author_id: string }>(
    ctx.db,
    `SELECT p.author_id, ${PARTY_COLS} FROM posts p JOIN post_parties y ON y.post_id = p.id WHERE p.id = ?1`,
    postId, uid,
  );
  if (!r) throw notFound();
  return r;
}

async function enter(ctx: Ctx): Promise<string> {
  if (!timelineOn(ctx)) throw notFound();
  return requireActive(ctx);
}

/** เข้าร่วม → ห้องแชทของตี้ · กดซ้ำ/เน็ตหลุดแล้วกดใหม่ = ห้องเดิม */
export async function joinParty(ctx: Ctx, postId: string): Promise<{ room: string }> {
  const uid = await enter(ctx);
  const before = await visibleParty(ctx, uid, postId);
  const room = `dm:${before.thread_id}`;
  if (before.am_in) return { room };
  if (before.author_id === uid) throw invalid("party_own");
  const now = ctx.now();
  const cutoff = ageCutoff(ADULT_AGE, now);
  // batch = ธุรกรรมเดียว: สร้างกลุ่ม (ครั้งแรก) → คนชวน → ฉัน · เข้าไม่ได้ = ไม่มีอะไรถูกเขียน
  const [, , mine] = await ctx.db.batch([
    stmt(ctx.db, `INSERT INTO dm_threads (id, is_group, name, created_by, created_at) SELECT y.thread_id, 1, y.topic, p.author_id, ?3 ${JOINABLE} ON CONFLICT DO NOTHING`, postId, uid, now, cutoff),
    // เฉพาะกลุ่มที่เพิ่งเกิด (ยังไม่มีสมาชิก และคนชวนไม่เคยออก)
    stmt(
      ctx.db,
      `INSERT INTO dm_members (thread_id, user_id, joined_at) SELECT t.id, p.author_id, ?2 FROM post_parties y JOIN posts p ON p.id = y.post_id JOIN dm_threads t ON t.id = y.thread_id
       WHERE y.post_id = ?1 AND NOT EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = t.id)
         AND NOT EXISTS (SELECT 1 FROM room_history h WHERE h.user_id = p.author_id AND h.room = 'dm:' || t.id) ON CONFLICT DO NOTHING`,
      postId, now,
    ),
    stmt(ctx.db, `INSERT INTO dm_members (thread_id, user_id, joined_at) SELECT y.thread_id, ?2, ?3 ${JOINABLE} ON CONFLICT DO NOTHING`, postId, uid, now, cutoff),
  ]);
  const after = await visibleParty(ctx, uid, postId);
  const party = partyOf(after, now)!;
  if (party.state !== "in") {
    // ยังดูเปิดอยู่แต่เข้าไม่ได้ = บล็อก/กติกาผู้เยาว์ → ตอบกลาง ๆ
    throw new AppError(party.state === "open" ? "party_unavailable" : `party_${party.state}`, 409);
  }
  if (mine.meta.changes) await notifyUsers(ctx.env, [after.author_id, uid], { t: "rooms" }).catch(() => 0);
  return { room };
}

/** คนชวนปิดรับ (กลุ่มแชทอยู่ต่อ) */
export async function closeParty(ctx: Ctx, postId: string): Promise<void> {
  const uid = await enter(ctx);
  const r = await run(
    ctx.db,
    "UPDATE post_parties SET closed_at = coalesce(closed_at, ?1) WHERE post_id = ?2 AND EXISTS (SELECT 1 FROM posts p WHERE p.id = ?2 AND p.author_id = ?3 AND p.deleted_at IS NULL)",
    ctx.now(), postId, uid,
  );
  if (!r.meta.changes) throw notFound();
}
