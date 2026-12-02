/**
 * เกม (#esport-p3): แคตตาล็อก, อันดับต่อโซน, หน้าเกม, กำลังเล่น/เกมโปรด, กิจกรรมเซิร์ฟเวอร์, เกมในเครือ AaiixZ
 * หน้าเว็บอ่าน D1 อย่างเดียว (ข้อมูลภายนอกมาจาก cron) · คะแนนคำนวณตอนอ่าน (ไม่เขียน D1)
 */
import { ageGroupOf, requireActive, requireServerAdmin, requireServerMember, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { invalid, notFound } from "../errors";
import { activityOf, parseWeights, rankGames, type GameScore } from "../games/score";
import { utcDay } from "../usage";
import { joinDiscoverableServer } from "./servers";
import { REAL_GAME_SQL, genreGroup, searchText, type GenreGroup } from "../games/catalog-rules";

export interface GameRow {
  id: string;
  slug: string;
  name: string;
  cover_url: string | null;
  genres: string;
  platforms: string;
  steam_appid: number | null;
  is_affiliate: number;
  affiliate_url: string | null;
}
const GAME_COLS = "g.id, g.slug, g.name, g.cover_url, g.genres, g.platforms, g.steam_appid, g.is_affiliate, g.affiliate_url";

/** ลิงก์เกมในเครือ = หน้าแรกเท่านั้น (ตัด path/query ทิ้ง กันลิงก์หน้าเติม Gold/shop) */
export function affiliateHome(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? `${u.origin}/` : null;
  } catch {
    return null;
  }
}

export async function listCatalog(ctx: Ctx, q?: string | null) {
  requireUser(ctx);
  const term = (q ?? "").trim().toLowerCase();
  return all<Pick<GameRow, "id" | "slug" | "name" | "cover_url" | "is_affiliate">>(
    ctx.db,
    term
      ? `SELECT g.id, g.slug, g.name, g.cover_url, g.is_affiliate FROM games g WHERE ${REAL_GAME_SQL} AND (lower(g.name) LIKE ?1 OR lower(g.aliases) LIKE ?1) ORDER BY g.is_affiliate DESC, g.name LIMIT 30`
      : `SELECT g.id, g.slug, g.name, g.cover_url, g.is_affiliate FROM games g WHERE ${REAL_GAME_SQL} ORDER BY g.is_affiliate DESC, g.name LIMIT 300`,
    ...(term ? [`%${term.replace(/[%_]/g, "")}%`] : []),
  );
}

export interface PickerGame {
  id: string;
  name: string;
  slug: string;
  group: GenreGroup;
  affiliate: boolean;
  /** ชื่อ + ชื่อย่อ + slug (ตัวพิมพ์เล็ก) สำหรับค้นหาฝั่งเครื่อง */
  q: string;
  /** ลำดับความนิยมในโซน (1 = นิยมสุด · 0 = ยังไม่มีอันดับ) — รายชื่อในหมวดเรียงตามนี้ ไม่ใช่ A–Z */
  rank: number;
}

/**
 * ข้อมูลตัวเลือกเกม (#esport-games-picker) — คำขอเดียว: เกมจริงทั้งหมด + 12 อันดับในโซน
 * ไม่ส่ง cover_url (รูปจากโดเมนอื่น = IP ผู้ใช้หลุด) · ตัวเลือกใช้ตัวอักษร + ไอคอนแนวเกมแทน
 */
export async function pickerCatalog(ctx: Ctx, zone: string) {
  requireUser(ctx);
  const [rows, ranking] = await Promise.all([
    all<{ id: string; slug: string; name: string; genres: string; aliases: string; is_affiliate: number }>(
      ctx.db,
      `SELECT g.id, g.slug, g.name, g.genres, g.aliases, g.is_affiliate FROM games g WHERE ${REAL_GAME_SQL} ORDER BY g.name LIMIT 400`,
    ),
    zoneRanking(ctx, zone, 400).catch(() => [] as RankedGame[]),
  ]);
  const rankOf = new Map(ranking.map((r, i) => [r.gameId, i + 1]));
  const games: PickerGame[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    group: genreGroup(r.id, r.genres, r.name),
    affiliate: r.is_affiliate === 1,
    q: searchText(r.name, r.slug, r.aliases),
    rank: rankOf.get(r.id) ?? 0,
  }));
  // เกมในเครือ: Lumivara ก่อน
  const affiliates = games.filter((g) => g.affiliate).sort((a, b) => (a.slug === "lumivara" ? -1 : b.slug === "lumivara" ? 1 : a.name.localeCompare(b.name)));
  return { games, affiliates: affiliates.map((g) => g.id), popular: ranking.slice(0, 12).map((r) => r.gameId) };
}

export async function gameBySlug(ctx: Ctx, slug: string): Promise<GameRow> {
  const g = await first<GameRow>(ctx.db, `SELECT ${GAME_COLS} FROM games g WHERE g.slug = ?`, slug);
  if (!g) throw notFound("game_not_found");
  return g;
}

export type RankedGame = GameScore & { game: GameRow };
const RANKING_TTL_S = 600;

/**
 * อันดับเกมยอดนิยมของโซน (ไม่รวมเกมในเครือ) — cache ผลต่อโซน 10 นาทีด้วย Cache API (#esport-safety 0a)
 * ไม่เขียน D1 เพิ่ม · บน workers.dev Cache API ไม่ทำงาน (คำนวณใหม่ทุกครั้ง) แต่บนโดเมนจริงทำงาน
 */
export async function zoneRanking(ctx: Ctx, zone: string, limit = 30): Promise<RankedGame[]> {
  requireUser(ctx);
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const key = new Request(`https://arena-cache.internal/games-ranking/${encodeURIComponent(zone)}?limit=${limit}`);
  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return (await hit.json()) as RankedGame[];
  }
  const result = await computeZoneRanking(ctx, zone, limit);
  if (cache) {
    await cache
      .put(key, new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${RANKING_TTL_S}` } }))
      .catch(() => {});
  }
  return result;
}

async function computeZoneRanking(ctx: Ctx, zone: string, limit: number): Promise<RankedGame[]> {
  const since = utcDay(ctx.now() - 6 * 24 * 3600_000);
  const [act, ext, playing, favs, members, games] = await Promise.all([
    all<{ game_id: string; messages: number; joins: number; lfg: number }>(
      ctx.db,
      "SELECT game_id, sum(messages) AS messages, sum(joins) AS joins, sum(lfg) AS lfg FROM game_activity_daily WHERE zone = ? AND day >= ? GROUP BY game_id",
      zone,
      since,
    ),
    all<{ game_id: string; twitch_rank: number | null; steam_players: number | null }>(ctx.db, "SELECT game_id, twitch_rank, steam_players FROM game_external"),
    all<{ game_id: string; n: number }>(
      ctx.db,
      "SELECT playing_game_id AS game_id, count(*) AS n FROM profiles WHERE country_zone = ? AND playing_game_id IS NOT NULL AND playing_since > ? GROUP BY playing_game_id",
      zone,
      ctx.now() - 24 * 3600_000,
    ),
    all<{ game_id: string; n: number }>(
      ctx.db,
      "SELECT f.game_id, count(*) AS n FROM favorite_games f JOIN profiles p ON p.id = f.user_id WHERE p.country_zone = ? GROUP BY f.game_id",
      zone,
    ),
    first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM profiles WHERE country_zone = ? AND onboarded_at IS NOT NULL", zone),
    all<GameRow>(ctx.db, `SELECT ${GAME_COLS} FROM games g WHERE g.is_affiliate = 0 AND ${REAL_GAME_SQL}`),
  ]);
  const by = <T extends { game_id: string }>(rows: T[]) => new Map(rows.map((r) => [r.game_id, r]));
  const actM = by(act);
  const extM = by(ext);
  const playM = by(playing);
  const favM = by(favs);
  const signals = games.map((g) => {
    const a = actM.get(g.id);
    const e = extM.get(g.id);
    return {
      gameId: g.id,
      activity: activityOf({ messages: a?.messages ?? 0, joins: a?.joins ?? 0, lfg: a?.lfg ?? 0, playing: playM.get(g.id)?.n ?? 0, favorites: favM.get(g.id)?.n ?? 0 }),
      twitchRank: e?.twitch_rank ?? null,
      steamPlayers: e?.steam_players ?? null,
    };
  });
  const scores = rankGames(signals, { zoneMembers: members?.n ?? 0, weights: parseWeights(ctx.env.GAME_SCORE_WEIGHTS) });
  const gm = new Map(games.map((g) => [g.id, g]));
  return scores.slice(0, limit).map((s) => ({ ...s, game: gm.get(s.gameId)! }));
}

/** เกมในเครือ AaiixZ — แยกจากอันดับ · ลิงก์หน้าแรกเท่านั้น (ไม่มีลิงก์เติม Gold ทั้งวัยรุ่นและผู้ใหญ่) */
export async function affiliateGames(ctx: Ctx) {
  requireUser(ctx);
  const rows = await all<GameRow>(ctx.db, `SELECT ${GAME_COLS} FROM games g WHERE g.is_affiliate = 1 ORDER BY g.slug = 'lumivara' DESC, g.name`);
  return rows.map((g) => ({ id: g.id, slug: g.slug, name: g.name, cover_url: g.cover_url, featured: g.slug === "lumivara", home: affiliateHome(g.affiliate_url) }));
}

/** หน้าเกม: กลุ่มยอดนิยมในโซน + กิจกรรมที่ประกาศ */
export async function gamePage(ctx: Ctx, slug: string, zone: string) {
  const uid = requireUser(ctx);
  const game = await gameBySlug(ctx, slug);
  const [servers, events] = await Promise.all([
    all<{ id: string; name: string; description: string | null; member_count: number; is_member: number }>(
      ctx.db,
      `SELECT s.id, s.name, s.description, s.member_count,
              EXISTS (SELECT 1 FROM members m WHERE m.server_id = s.id AND m.user_id = ?) AS is_member
       FROM servers s WHERE s.game_id = ? AND s.country_zone = ? AND s.is_discoverable = 1
       ORDER BY s.member_count DESC LIMIT 10`,
      uid,
      game.id,
      zone,
    ),
    // กิจกรรมที่จะมาถึงของเซิร์ฟเวอร์สาธารณะในโซน หรือเซิร์ฟเวอร์ที่ฉันเป็นสมาชิก
    all<{ id: string; title: string; kind: string; starts_at: number; ends_at: number | null; server_id: string; server_name: string }>(
      ctx.db,
      `SELECT e.id, e.title, e.kind, e.starts_at, e.ends_at, s.id AS server_id, s.name AS server_name
       FROM server_events e JOIN servers s ON s.id = e.server_id
       WHERE s.game_id = ? AND coalesce(e.ends_at, e.starts_at) >= ?
         AND ((s.is_discoverable = 1 AND s.country_zone = ?) OR EXISTS (SELECT 1 FROM members m WHERE m.server_id = s.id AND m.user_id = ?))
       ORDER BY e.starts_at LIMIT 20`,
      game.id,
      ctx.now(),
      zone,
      uid,
    ),
  ]);
  return {
    game: { ...game, home: game.is_affiliate ? affiliateHome(game.affiliate_url) : null, affiliate_url: undefined },
    servers,
    events,
  };
}

/** ปุ่ม "เข้ากลุ่มเกมนี้" = เข้าเซิร์ฟเวอร์สาธารณะที่ใหญ่สุดของเกมในโซน */
export async function joinGameGroup(ctx: Ctx, slug: string, zone: string) {
  await requireActive(ctx);
  const game = await gameBySlug(ctx, slug);
  const s = await first<{ id: string }>(
    ctx.db,
    "SELECT id FROM servers WHERE game_id = ? AND country_zone = ? AND is_discoverable = 1 ORDER BY member_count DESC LIMIT 1",
    game.id,
    zone,
  );
  if (!s) throw notFound("no_group_for_game");
  return joinDiscoverableServer(ctx, s.id);
}

// ───────── โปรไฟล์: กำลังเล่น + เกมโปรด ─────────

export async function setPlaying(ctx: Ctx, gameId: string | null) {
  const uid = await requireActive(ctx);
  if (gameId && !(await first(ctx.db, "SELECT 1 AS x FROM games WHERE id = ?", gameId))) throw invalid("invalid_game");
  await run(ctx.db, "UPDATE profiles SET playing_game_id = ?, playing_since = ? WHERE id = ?", gameId, gameId ? ctx.now() : null, uid);
}

export async function setFavorites(ctx: Ctx, gameIds: string[]) {
  const uid = await requireActive(ctx);
  const ids = [...new Set(gameIds)].slice(0, 5);
  if (ids.length) {
    const n = await first<{ n: number }>(ctx.db, `SELECT count(*) AS n FROM games WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
    if ((n?.n ?? 0) !== ids.length) throw invalid("invalid_game");
  }
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM favorite_games WHERE user_id = ?").bind(uid),
    ...ids.map((g) => ctx.db.prepare("INSERT INTO favorite_games (user_id, game_id, created_at) VALUES (?, ?, ?)").bind(uid, g, ctx.now())),
  ]);
}

export async function myGames(ctx: Ctx) {
  const uid = requireUser(ctx);
  const [p, favs] = await Promise.all([
    first<{ playing_game_id: string | null; playing_since: number | null }>(ctx.db, "SELECT playing_game_id, playing_since FROM profiles WHERE id = ?", uid),
    all<{ game_id: string }>(ctx.db, "SELECT game_id FROM favorite_games WHERE user_id = ? ORDER BY created_at", uid),
  ]);
  const playing = p?.playing_game_id && (p.playing_since ?? 0) > ctx.now() - 24 * 3600_000 ? p.playing_game_id : null;
  return { playing, favorites: favs.map((f) => f.game_id) };
}

/** สิ่งที่คนอื่นเห็นในโปรไฟล์ (กำลังเล่น ≤ 24 ชม. + เกมโปรด) */
export async function publicGames(ctx: Ctx, userId: string) {
  requireUser(ctx);
  const p = await first<{ name: string | null; slug: string | null; playing_since: number | null }>(
    ctx.db,
    "SELECT g.name, g.slug, p.playing_since FROM profiles p LEFT JOIN games g ON g.id = p.playing_game_id WHERE p.id = ?",
    userId,
  );
  const favs = await all<{ name: string; slug: string }>(
    ctx.db,
    "SELECT g.name, g.slug FROM favorite_games f JOIN games g ON g.id = f.game_id WHERE f.user_id = ? ORDER BY f.created_at",
    userId,
  );
  const playing = p?.slug && (p.playing_since ?? 0) > ctx.now() - 24 * 3600_000 ? { name: p.name!, slug: p.slug } : null;
  return { playing, favorites: favs };
}

// ───────── กิจกรรม/ทัวร์นาเมนต์ของเซิร์ฟเวอร์ (วันเวลาเท่านั้น ไม่มีค่าสมัคร/รางวัลเงิน) ─────────

export async function createEvent(ctx: Ctx, serverId: string, input: { title: string; kind?: "event" | "tournament"; starts_at: number; ends_at?: number | null }) {
  const uid = requireUser(ctx);
  await requireServerAdmin(ctx, serverId);
  const title = String(input.title ?? "").trim();
  if (title.length < 2 || title.length > 80) throw invalid("invalid_title");
  const starts = Number(input.starts_at);
  const ends = input.ends_at ? Number(input.ends_at) : null;
  if (!Number.isFinite(starts) || starts < ctx.now() - 3600_000 || (ends !== null && ends < starts)) throw invalid("invalid_time");
  const id = uuid();
  await run(
    ctx.db,
    "INSERT INTO server_events (id, server_id, title, kind, starts_at, ends_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    serverId,
    title,
    input.kind === "tournament" ? "tournament" : "event",
    starts,
    ends,
    uid,
    ctx.now(),
  );
  return id;
}

export async function listServerEvents(ctx: Ctx, serverId: string) {
  await requireServerMember(ctx, serverId);
  return all<{ id: string; title: string; kind: string; starts_at: number; ends_at: number | null }>(
    ctx.db,
    "SELECT id, title, kind, starts_at, ends_at FROM server_events WHERE server_id = ? AND coalesce(ends_at, starts_at) >= ? ORDER BY starts_at",
    serverId,
    ctx.now() - 3600_000,
  );
}

export async function deleteEvent(ctx: Ctx, eventId: string) {
  const e = await first<{ server_id: string }>(ctx.db, "SELECT server_id FROM server_events WHERE id = ?", eventId);
  if (!e) throw notFound();
  await requireServerAdmin(ctx, e.server_id);
  await run(ctx.db, "DELETE FROM server_events WHERE id = ?", eventId);
}

export const viewerAgeGroup = async (ctx: Ctx) => {
  const p = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", requireUser(ctx));
  return ageGroupOf(p?.birth_date ?? null, ctx.now());
};

/** ปกเกมผ่านเรา (#esport-lumivara-logo): ดึงเฉพาะโฮสต์ที่รู้จัก · cache ฝั่ง Cloudflare + เบราว์เซอร์ 7 วัน · ผู้ใช้ไม่ต่อตรงโดเมนอื่น */
export const COVER_HOSTS = ["static-cdn.jtvnw.net", "images.igdb.com"];
export async function coverUrlOf(db: D1Database, gameId: string): Promise<string | null> {
  const r = await first<{ cover_url: string | null }>(db, "SELECT cover_url FROM games WHERE id = ?", gameId);
  if (!r?.cover_url) return null;
  try {
    const u = new URL(r.cover_url);
    return u.protocol === "https:" && COVER_HOSTS.includes(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
