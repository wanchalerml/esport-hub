/**
 * ไทม์ไลน์เพื่อน (#timeline T1 · issue #213): โพสต์ข้อความล้วน · อยู่ D1 ทั้งหมด ไม่ปลุก DO
 * - ใครเห็น = visiblePosts() ใน authz.ts ที่เดียว · ปิดด้วย TIMELINE_ENABLED (ไม่ใช่ "1" = ทุกทางตอบ 404)
 * - ฟีด: เพื่อน + ตัวเอง ย้อนหลัง 30 วัน เรียงเวลาอย่างเดียว · หาผู้สมัครทีละช่วงเวลา (ใหม่ก่อน) จาก index → พอครบหน้าก็หยุด ไม่อ่านทั้ง 30 วัน
 * - คนอื่นไม่รู้ว่าโพสต์จำกัดผู้ชม (audience ส่งให้เจ้าของเท่านั้น)
 */
import { requireActive, requireAppAdmin, visiblePosts } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { blockedHost, loadSafetyLists, maskProfanity } from "../safety/filter";
import { assertDailyLimit } from "../safety/limits";
import { avatarSql } from "./avatar-url";
import { insertParty, parseParty, PARTY_COLS, partyOf, type Party, type PartyRow } from "./party";

export const POST_MAX = 2000;
export const POST_PAGE = 20;
export const POST_PEOPLE_MAX = 500;
const DAY = 24 * 3600_000;
/** ขอบช่วงเวลาที่ฟีดค้น (วัน) */
const WINDOWS = [2, 9, 30];
/** ผู้สมัครที่มองไม่เห็นเยอะผิดปกติ → คืนหน้าสั้นพร้อม next แทนการอ่านต่อไม่จบ */
const MAX_ROUNDS = 8;
const KEEP_DELETED = 7 * DAY;

export const AUDIENCES = ["friends", "only", "except", "me"] as const;
export type Audience = (typeof AUDIENCES)[number];

export interface PostItem {
  id: string;
  author: { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
  body: string;
  created_at: number;
  mine: boolean;
  /** เฉพาะเจ้าของ */
  audience?: Audience;
  /** #party-post: โพสต์ชวนเข้าตี้ */
  party?: Party;
}
export interface PostPage {
  posts: PostItem[];
  next: string | null;
}

export const timelineOn = (ctx: Pick<Ctx, "env">) => ctx.env.TIMELINE_ENABLED === "1";
async function enter(ctx: Ctx): Promise<string> {
  if (!timelineOn(ctx)) throw notFound();
  return requireActive(ctx);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** id มาจากเครื่องผู้ใช้ → กดซ้ำ/เน็ตหลุดแล้วส่งใหม่ = โพสต์เดียว */
export async function createPost(ctx: Ctx, input: { id?: unknown; body?: unknown; audience?: unknown; people?: unknown; party?: unknown }): Promise<{ id: string }> {
  const uid = await enter(ctx);
  const id = String(input.id ?? "");
  if (!UUID.test(id)) throw invalid("invalid_id");
  const old = await first<{ author_id: string }>(ctx.db, "SELECT author_id FROM posts WHERE id = ?", id);
  if (old) {
    if (old.author_id !== uid) throw invalid("invalid_id");
    return { id };
  }
  const audience = input.audience as Audience;
  if (!AUDIENCES.includes(audience) || (input.party && audience === "me")) throw invalid("invalid_audience");
  const raw = String(input.body ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!raw && !input.party) throw invalid("empty_message");
  if (raw.length > POST_MAX) throw invalid("content_too_long");
  let people: string[] = [];
  if (audience === "only" || audience === "except") {
    people = [...new Set(Array.isArray(input.people) ? input.people.map(String) : [])];
    if (!people.length || people.length > POST_PEOPLE_MAX) throw invalid("invalid_people");
    const ok = await first<{ n: number }>(
      ctx.db,
      "SELECT count(*) AS n FROM json_each(?2) j CROSS JOIN friendships f ON f.user_a = min(?1, j.value) AND f.user_b = max(?1, j.value)",
      uid,
      JSON.stringify(people),
    );
    if (ok?.n !== people.length) throw invalid("invalid_people");
  }
  const party = input.party ? await parseParty(ctx, uid, input.party) : null;
  const lists = await loadSafetyLists(ctx.db);
  if (blockedHost(raw, lists.domains)) throw invalid("blocked_link");
  const body = maskProfanity(raw, lists.words).text.slice(0, POST_MAX);
  await assertDailyLimit(ctx, uid, "posts");
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO posts (id, author_id, body, audience, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING").bind(id, uid, body, audience, ctx.now()),
    ctx.db
      .prepare("INSERT OR IGNORE INTO post_people (post_id, user_id) SELECT p.id, j.value FROM posts p, json_each(?3) j WHERE p.id = ?1 AND p.author_id = ?2")
      .bind(id, uid, JSON.stringify(people)),
    ...(party ? [insertParty(ctx, id, uid, party)] : []),
  ]);
  return { id };
}

const parseCursor = (c: string | null | undefined) => {
  const m = /^(\d{1,16})_([0-9a-f-]{36}|~)$/.exec(c ?? "");
  return m ? { at: Number(m[1]), id: m[2] } : null;
};

/** mine = โพสต์ของฉันทั้งหมด (ไม่จำกัด 30 วัน เพื่อให้กลับไปลบได้) */
export async function listPosts(ctx: Ctx, opts: { before?: string | null; mine?: boolean } = {}): Promise<PostPage> {
  const uid = await enter(ctx);
  const now = ctx.now();
  let cur = parseCursor(opts.before) ?? { at: now + 60_000, id: "" };
  const got: string[] = [];
  let more = true;
  type Cand = { id: string; created_at: number };
  for (let round = 0; got.length < POST_PAGE && more && round < MAX_ROUNDS; round++) {
    let cand: Cand[] = [];
    if (opts.mine) {
      cand = await all<Cand>(
        ctx.db,
        `SELECT id, created_at FROM posts INDEXED BY posts_feed WHERE author_id = ?1 AND deleted_at IS NULL AND created_at <= ?2 AND (created_at < ?2 OR id < ?3)
         ORDER BY created_at DESC, id DESC LIMIT ?4`,
        uid, cur.at, cur.id, POST_PAGE + 1,
      );
      more = cand.length > POST_PAGE;
    } else {
      const floor = WINDOWS.map((d) => now - d * DAY).find((x) => x < cur.at);
      if (floor === undefined) {
        more = false;
        break;
      }
      cand = await all<Cand>(
        ctx.db,
        `WITH f (id) AS (SELECT ?1 UNION ALL SELECT user_b FROM friendships WHERE user_a = ?1 UNION ALL SELECT user_a FROM friendships WHERE user_b = ?1)
         SELECT p.id, p.created_at FROM f CROSS JOIN posts p INDEXED BY posts_feed ON p.author_id = f.id
         WHERE p.deleted_at IS NULL AND p.created_at > ?2 AND p.created_at <= ?3 AND (p.created_at < ?3 OR p.id < ?4) AND (p.audience <> 'me' OR p.author_id = ?1)
         ORDER BY p.created_at DESC, p.id DESC LIMIT ?5`,
        uid, floor, cur.at, cur.id, POST_PAGE + 1,
      );
      // ช่วงนี้หมดแล้ว → ไปช่วงเก่ากว่า (ขอบช่วงถูกอ่านในช่วงถัดไป: id สูงสุด = ไม่ข้ามโพสต์ที่เวลาเท่ากัน)
      if (cand.length <= POST_PAGE) cur = { at: floor, id: "~" };
    }
    const see = await visiblePosts(ctx.db, uid, cand.map((c) => c.id), now);
    for (const c of cand) {
      if (got.length >= POST_PAGE) break;
      if (see.has(c.id)) got.push(c.id);
      if (opts.mine || cand.length > POST_PAGE || got.length >= POST_PAGE) cur = { at: c.created_at, id: c.id };
    }
  }
  if (!opts.mine && cur.at <= now - WINDOWS.at(-1)! * DAY) more = false;
  const rows = got.length
    ? await all<{ id: string; author_id: string; body: string; audience: Audience; created_at: number; username: string | null; display_name: string | null; avatar_url: string | null } & PartyRow>(
        ctx.db,
        `SELECT p.id, p.author_id, p.body, p.audience, p.created_at, a.username, a.display_name, ${avatarSql("a")} AS avatar_url, ${PARTY_COLS}
         FROM json_each(?1) j CROSS JOIN posts p ON p.id = j.value CROSS JOIN profiles a ON a.id = p.author_id LEFT JOIN post_parties y ON y.post_id = p.id ORDER BY p.created_at DESC, p.id DESC`,
        JSON.stringify(got), uid,
      )
    : [];
  return {
    posts: rows.map((r) => ({
      id: r.id,
      author: { id: r.author_id, username: r.username, display_name: r.display_name, avatar_url: r.avatar_url },
      body: r.body,
      created_at: r.created_at,
      mine: r.author_id === uid,
      ...(r.author_id === uid ? { audience: r.audience } : {}),
      ...(r.kind ? { party: partyOf(r, now)! } : {}),
    })),
    next: more ? `${cur.at}_${cur.id}` : null,
  };
}

export async function deletePost(ctx: Ctx, id: string): Promise<void> {
  const uid = await enter(ctx);
  const r = await run(ctx.db, "UPDATE posts SET deleted_at = ? WHERE id = ? AND author_id = ? AND deleted_at IS NULL", ctx.now(), id, uid);
  if (!r.meta.changes) throw notFound();
}

/** แอดมินซ่อนจากคิวรีวิว (ใช้ได้แม้ปิดสวิตช์) */
export async function adminHidePost(ctx: Ctx, id: string): Promise<void> {
  await requireAppAdmin(ctx);
  const r = await run(ctx.db, "UPDATE posts SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", ctx.now(), id);
  if (!r.meta.changes) throw notFound();
}

/** สำเนาตอนรายงาน (ต้องมองเห็นได้จริง) */
export async function postSnapshot(ctx: Ctx, id: string) {
  const uid = await enter(ctx);
  if (!(await visiblePosts(ctx.db, uid, [id], ctx.now())).has(id)) throw forbidden("target_not_visible");
  return (await first<{ id: string; author_id: string; body: string; created_at: number; party_topic: string | null }>(
    ctx.db,
    "SELECT p.id, p.author_id, p.body, p.created_at, y.topic AS party_topic FROM posts p LEFT JOIN post_parties y ON y.post_id = p.id WHERE p.id = ?",
    id,
  ))!;
}

/** cron: ลบจริงเมื่อครบ 7 วันหลังกดลบ */
export async function cleanupPosts(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM posts WHERE deleted_at IS NOT NULL AND deleted_at < ?", ctx.now() - KEEP_DELETED);
}
