/**
 * LFG หาทีม (#esport-p3 ข้อ 6)
 * - โพสต์ตามเกม แรงก์ โซน ภาษา เวลา · หมดอายุเอง (ค่าเริ่มต้น 24 ชม. สูงสุด 72)
 * - มองเห็น: ไม่บล็อกกัน · ผู้ดูเป็นวัยรุ่น/ไม่รู้อายุ → เห็นเฉพาะโพสต์ของเพื่อน (คนที่ส่ง DM ถึงได้)
 *            โพสต์ของวัยรุ่น/ไม่รู้อายุ → เห็นเฉพาะเพื่อน (กันคนแปลกหน้าทักผู้เยาว์ แม้อยู่เซิร์ฟเวอร์เดียวกัน · #chat-pr-sweep-review)
 * - กดเข้าร่วม = เปิด DM ตาม canDm (teen-by-default เดิม) · เจ้าของโพสต์รวมคนที่เข้าร่วมเป็นกลุ่ม DM ได้
 */
import { ageGroupOf, canDm, isBlockedBetween, requireActive, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { utcDay } from "../usage";
import { createGroupDm, startDm } from "./dm";
import { assertDailyLimit } from "../safety/limits";

const MAX_OPEN_PER_USER = 3;

export interface LfgInput {
  game_id: string;
  zone?: string;
  rank?: string | null;
  language?: string | null;
  play_time?: string | null;
  note?: string | null;
  slots?: number;
  expires_hours?: number;
}

export interface LfgPost {
  id: string;
  author_id: string;
  author_name: string | null;
  game_id: string;
  zone: string;
  rank: string | null;
  language: string | null;
  play_time: string | null;
  note: string | null;
  slots: number;
  joined: number;
  created_at: number;
  expires_at: number;
}

const clip = (s: string | null | undefined, n: number) => {
  const v = (s ?? "").trim();
  if (v.length > n) throw invalid("field_too_long");
  return v || null;
};

export async function createLfg(ctx: Ctx, input: LfgInput): Promise<string> {
  const uid = await requireActive(ctx);
  const game = await first<{ id: string }>(ctx.db, "SELECT id FROM games WHERE id = ?", input.game_id);
  if (!game) throw invalid("invalid_game");
  const me = await first<{ country_zone: string }>(ctx.db, "SELECT country_zone FROM profiles WHERE id = ?", uid);
  const zone = input.zone ?? me?.country_zone ?? "global";
  if (!(await first(ctx.db, "SELECT 1 AS x FROM country_zones WHERE code = ?", zone))) throw invalid("invalid_zone");
  const now = ctx.now();
  await assertDailyLimit(ctx, uid, "lfg");
  const open = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM lfg_posts WHERE author_id = ? AND closed_at IS NULL AND expires_at > ?", uid, now);
  if ((open?.n ?? 0) >= MAX_OPEN_PER_USER) throw invalid("too_many_open_posts");
  const hours = Math.min(Math.max(Math.round(input.expires_hours ?? 24), 1), 72);
  const slots = Math.min(Math.max(Math.round(input.slots ?? 1), 1), 9);
  const id = uuid();
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO lfg_posts (id, author_id, game_id, zone, rank, language, play_time, note, slots, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, uid, game.id, zone, clip(input.rank, 30), clip(input.language, 10), clip(input.play_time, 60), clip(input.note, 300), slots, now, now + hours * 3600_000),
    ctx.db
      .prepare(
        `INSERT INTO game_activity_daily (day, zone, game_id, lfg) VALUES (?, ?, ?, 1)
         ON CONFLICT (day, zone, game_id) DO UPDATE SET lfg = lfg + 1`,
      )
      .bind(utcDay(now), zone, game.id),
  ]);
  return id;
}

/** โพสต์ที่ผู้ดูมองเห็นได้ (กติกาวัยรุ่น/บล็อกอยู่ใน SQL) */
export async function listLfg(ctx: Ctx, gameId: string, zone: string): Promise<LfgPost[]> {
  const uid = requireUser(ctx);
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  const viewerTeen = ageGroupOf(me?.birth_date ?? null, ctx.now()) !== "adult";
  return all<LfgPost>(
    ctx.db,
    `SELECT l.id, l.author_id, coalesce(p.display_name, p.username) AS author_name, l.game_id, l.zone, l.rank, l.language,
            l.play_time, l.note, l.slots, l.created_at, l.expires_at,
            (SELECT count(*) FROM lfg_joins j WHERE j.post_id = l.id) AS joined
     FROM lfg_posts l JOIN profiles p ON p.id = l.author_id
     WHERE l.game_id = ?1 AND l.zone = ?2 AND l.closed_at IS NULL AND l.expires_at > ?3
       AND p.onboarded_at IS NOT NULL AND p.parental_consent <> 'required' AND p.suspended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?4 AND b.blocked_id = l.author_id) OR (b.blocker_id = l.author_id AND b.blocked_id = ?4))
       AND (
         l.author_id = ?4
         OR EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?4 AND f.user_b = l.author_id) OR (f.user_a = l.author_id AND f.user_b = ?4))
         OR (?5 = 0 AND p.age_group = 'adult')
       )
     ORDER BY l.created_at DESC LIMIT 50`,
    gameId,
    zone,
    ctx.now(),
    uid,
    viewerTeen ? 1 : 0,
  );
}

async function postOf(ctx: Ctx, postId: string) {
  const p = await first<{ id: string; author_id: string; slots: number; closed_at: number | null; expires_at: number }>(
    ctx.db,
    "SELECT id, author_id, slots, closed_at, expires_at FROM lfg_posts WHERE id = ?",
    postId,
  );
  if (!p) throw notFound();
  return p;
}

/** กดเข้าร่วม → DM กับเจ้าของโพสต์ (สิทธิ์เดียวกับ DM) */
export async function joinLfg(ctx: Ctx, postId: string): Promise<{ dm: string }> {
  const uid = await requireActive(ctx);
  const p = await postOf(ctx, postId);
  if (p.author_id === uid) throw invalid("own_post");
  if (p.closed_at || p.expires_at <= ctx.now()) throw invalid("post_closed");
  if (await isBlockedBetween(ctx.db, uid, p.author_id)) throw notFound();
  if (!(await canDm(ctx.db, uid, p.author_id, ctx.now()))) throw forbidden("dm_not_allowed");
  const joined = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM lfg_joins WHERE post_id = ? AND user_id <> ?", postId, uid);
  if ((joined?.n ?? 0) >= p.slots) throw invalid("post_full");
  const dm = await startDm(ctx, p.author_id);
  await run(
    ctx.db,
    "INSERT INTO lfg_joins (post_id, user_id, dm_thread, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
    postId,
    uid,
    dm,
    ctx.now(),
  );
  return { dm };
}

/** เจ้าของโพสต์รวมคนที่เข้าร่วมเป็นกลุ่ม DM (ทุกคนต้องผ่าน canDm ของเจ้าของ) */
export async function lfgGroup(ctx: Ctx, postId: string): Promise<{ dm: string }> {
  const uid = await requireActive(ctx);
  const p = await postOf(ctx, postId);
  if (p.author_id !== uid) throw forbidden();
  const joiners = (await all<{ user_id: string }>(ctx.db, "SELECT user_id FROM lfg_joins WHERE post_id = ?", postId)).map((j) => j.user_id);
  if (joiners.length < 2) throw invalid("need_two_joiners");
  const g = await createGroupDm(ctx, joiners, null);
  return { dm: g };
}

export async function lfgJoiners(ctx: Ctx, postId: string) {
  const uid = requireUser(ctx);
  const p = await postOf(ctx, postId);
  if (p.author_id !== uid) throw forbidden();
  return all<{ user_id: string; name: string | null; dm_thread: string | null }>(
    ctx.db,
    `SELECT j.user_id, coalesce(pr.display_name, pr.username) AS name, j.dm_thread FROM lfg_joins j JOIN profiles pr ON pr.id = j.user_id
     WHERE j.post_id = ? ORDER BY j.created_at`,
    postId,
  );
}

export async function closeLfg(ctx: Ctx, postId: string) {
  const uid = requireUser(ctx);
  const p = await postOf(ctx, postId);
  if (p.author_id !== uid) throw forbidden();
  await run(ctx.db, "UPDATE lfg_posts SET closed_at = ? WHERE id = ?", ctx.now(), postId);
}

/** snapshot สำหรับรายงานโพสต์ (ต้องมองเห็นได้) */
export async function lfgSnapshot(ctx: Ctx, postId: string) {
  const p = await first<LfgPost & { zone: string }>(ctx.db, "SELECT * FROM lfg_posts WHERE id = ?", postId);
  if (!p) throw notFound();
  const visible = await listLfg(ctx, p.game_id, p.zone);
  if (!visible.some((v) => v.id === postId)) throw forbidden("target_not_visible");
  return p;
}

/** เก็บกวาด (cron): โพสต์หมดอายุเกิน 7 วัน · กิจกรรมเก่ากว่า 35 วัน */
export async function cleanupLfg(ctx: Ctx) {
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM lfg_posts WHERE expires_at < ?").bind(ctx.now() - 7 * 24 * 3600_000),
    ctx.db.prepare("DELETE FROM game_activity_daily WHERE day < ?").bind(utcDay(ctx.now() - 35 * 24 * 3600_000)),
  ]);
}
