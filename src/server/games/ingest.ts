/**
 * cron ดึงข้อมูลเกมภายนอก (#esport-p3 ข้อ 3–4) — ฟรีทั้งหมด · ผลเก็บใน D1 · หน้าเว็บอ่าน D1 อย่างเดียว
 * - Twitch Get Top Games (ต้อง TWITCH_CLIENT_ID/SECRET) · IGDB (ใช้ token เดียวกัน) · Steam GetNumberOfCurrentPlayers (ไม่ต้อง key)
 * - Workers Free: ≤ 50 subrequest ภายนอก/ครั้ง → งานนี้ใช้ได้ไม่เกิน budget (ค่าเริ่มต้น 36) · ใช้ cron รายชั่วโมงตัวเดิม
 * - ไม่มี key → ข้าม Twitch/IGDB ไม่ error · ทำงานต่อด้วยข้อมูลสมาชิก + Steam
 */
import type { Env } from "../env";
import { nameKey } from "./score";
import { isGambling, NON_GAME_KEYS } from "./catalog-rules";

export class BudgetExceeded extends Error {
  constructor() {
    super("subrequest_budget_exceeded");
  }
}

/** fetch ที่นับจำนวน — เกิน budget = หยุดทันที */
export function budgetedFetch(limit: number) {
  let used = 0;
  const f = async (input: string, init?: RequestInit) => {
    if (used >= limit) throw new BudgetExceeded();
    used++;
    return fetch(input, init);
  };
  return Object.assign(f, { used: () => used, left: () => limit - used });
}

const TOP_EVERY_MS = 55 * 60_000;
const STEAM_EVERY_MS = 55 * 60_000;
const META_EVERY_MS = 7 * 24 * 3600_000;

async function state(db: D1Database, key: string): Promise<string | null> {
  return (await db.prepare("SELECT value FROM ingest_state WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
}
const setState = (db: D1Database, key: string, value: string) =>
  db.prepare("INSERT INTO ingest_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(key, value);

// ───────── ตัวแปลงผล (บริสุทธิ์ · วัด CPU ได้) ─────────
export interface TwitchGame {
  id: string;
  name: string;
  box_art_url?: string;
  igdb_id?: string;
}
export function parseTwitchTop(body: unknown): TwitchGame[] {
  const data = (body as { data?: TwitchGame[] })?.data;
  return Array.isArray(data) ? data.filter((g) => g && typeof g.id === "string" && typeof g.name === "string").slice(0, 100) : [];
}
export interface IgdbGame {
  id: number;
  name?: string;
  cover?: { image_id?: string };
  genres?: { name: string }[];
  platforms?: { abbreviation?: string; name?: string }[];
}
export function parseIgdb(body: unknown): IgdbGame[] {
  return Array.isArray(body) ? (body as IgdbGame[]).filter((g) => g && typeof g.id === "number") : [];
}
export function parseSteamPlayers(body: unknown): number | null {
  const r = (body as { response?: { player_count?: number; result?: number } })?.response;
  return r && r.result === 1 && typeof r.player_count === "number" ? r.player_count : null;
}
export const slugFromName = (name: string) => nameKey(name).slice(0, 60) || "game";

// ───────── รอบ cron ─────────
export interface IngestReport {
  fetches: number;
  twitch: "skipped_no_key" | "fresh" | "updated" | "failed";
  igdb: number;
  steam: number;
  errors: string[];
}

async function twitchToken(env: Env, f: ReturnType<typeof budgetedFetch>, now: number): Promise<string | null> {
  const cached = await state(env.DB, "twitch_token");
  if (cached) {
    const t = JSON.parse(cached) as { token: string; exp: number };
    if (t.exp - now > 3600_000) return t.token;
  }
  const res = await f(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(env.TWITCH_CLIENT_ID!)}&client_secret=${encodeURIComponent(env.TWITCH_CLIENT_SECRET!)}&grant_type=client_credentials`,
    { method: "POST" },
  );
  if (!res.ok) return null;
  const b = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!b.access_token) return null;
  await setState(env.DB, "twitch_token", JSON.stringify({ token: b.access_token, exp: now + (b.expires_in ?? 3600) * 1000 })).run();
  return b.access_token;
}

export async function runGamesIngest(env: Env, opts: { now?: number; budget?: number } = {}): Promise<IngestReport> {
  const now = opts.now ?? Date.now();
  const f = budgetedFetch(Math.min(opts.budget ?? 36, 40));
  const rep: IngestReport = { fetches: 0, twitch: "skipped_no_key", igdb: 0, steam: 0, errors: [] };
  const db = env.DB;
  try {
    // 1) Twitch top games (+ IGDB metadata) — เฉพาะเมื่อมี key
    if (env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET) {
      const last = Number((await state(db, "twitch_top_at")) ?? "0");
      if (now - last < TOP_EVERY_MS) rep.twitch = "fresh";
      else {
        const token = await twitchToken(env, f, now);
        const headers = token ? { "Client-Id": env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}` } : null;
        const res = headers ? await f("https://api.twitch.tv/helix/games/top?first=100", { headers }) : null;
        const top = res?.ok ? parseTwitchTop(await res.json()) : [];
        if (top.length === 0) rep.twitch = "failed";
        else {
          rep.twitch = "updated";
          const stmts: D1PreparedStatement[] = [db.prepare("UPDATE game_external SET twitch_rank = NULL, twitch_at = ?").bind(now)];
          // slug ไม่ซ้ำ: ชนกับเกมอื่น (ชื่อต่างแต่ slug เหมือน) → ต่อท้ายเลข Twitch id
          const existing = (await db.prepare("SELECT slug, name_key FROM games").all<{ slug: string; name_key: string }>()).results;
          const slugOwner = new Map(existing.map((x) => [x.slug, x.name_key]));
          // หมวดที่ไม่ใช่เกม (Just Chatting, ASMR ...) ไม่เพิ่มเข้าแคตตาล็อก (#esport-games-picker)
          top.filter((g) => !NON_GAME_KEYS.has(nameKey(g.name)) && !isGambling(g.name)).forEach((g, i) => {
            const key = nameKey(g.name) || `twitch${g.id}`;
            const id = `t-${g.id}`;
            let slug = slugFromName(g.name);
            if (slugOwner.has(slug) && slugOwner.get(slug) !== key) slug = `${slug.slice(0, 48)}${g.id.replace(/\D/g, "").slice(0, 12)}`;
            slugOwner.set(slug, key);
            stmts.push(
              db
                .prepare(
                  `INSERT INTO games (id, slug, name, name_key, twitch_id, igdb_id, cover_url, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (name_key) DO UPDATE SET twitch_id = excluded.twitch_id,
                     igdb_id = coalesce(games.igdb_id, excluded.igdb_id), cover_url = coalesce(games.cover_url, excluded.cover_url)`,
                )
                .bind(id, slug, g.name.slice(0, 120), key, g.id, g.igdb_id ? Number(g.igdb_id) : null,
                  g.box_art_url ? g.box_art_url.replace("{width}", "144").replace("{height}", "192") : null, now),
              db
                .prepare(
                  `INSERT INTO game_external (game_id, twitch_rank, twitch_at)
                   SELECT id, ?, ? FROM games WHERE twitch_id = ?
                   ON CONFLICT (game_id) DO UPDATE SET twitch_rank = excluded.twitch_rank, twitch_at = excluded.twitch_at`,
                )
                .bind(i + 1, now, g.id),
            );
          });
          stmts.push(setState(db, "twitch_top_at", String(now)));
          await db.batch(stmts);

          // IGDB: ปก/แนว/แพลตฟอร์ม ของเกมที่ยังไม่มีหรือเก่ากว่า 7 วัน (1 คำขอ ≤ 50 เกม)
          const need = (
            await db
              .prepare("SELECT id, igdb_id FROM games WHERE igdb_id IS NOT NULL AND (meta_fetched_at IS NULL OR meta_fetched_at < ?) LIMIT 50")
              .bind(now - META_EVERY_MS)
              .all<{ id: string; igdb_id: number }>()
          ).results;
          if (need.length && token && f.left() > 0) {
            const r = await f("https://api.igdb.com/v4/games", {
              method: "POST",
              headers: { "Client-ID": env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
              body: `fields name,cover.image_id,genres.name,platforms.abbreviation; where id = (${need.map((n) => n.igdb_id).join(",")}); limit 50;`,
            });
            const list = r.ok ? parseIgdb(await r.json()) : [];
            const ups = list.map((g) =>
              db
                .prepare("UPDATE games SET cover_url = coalesce(?, cover_url), genres = ?, platforms = ?, meta_fetched_at = ? WHERE igdb_id = ?")
                .bind(
                  g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_small/${g.cover.image_id}.jpg` : null,
                  JSON.stringify((g.genres ?? []).map((x) => x.name).slice(0, 5)),
                  JSON.stringify((g.platforms ?? []).map((x) => x.abbreviation ?? x.name).filter(Boolean).slice(0, 8)),
                  now,
                  g.id,
                ),
            );
            if (ups.length) await db.batch(ups);
            rep.igdb = list.length;
          }
        }
      }
    }

    // 2) Steam (ไม่ต้อง key) — รอบละไม่เกิน budget ที่เหลือ หมุนเกมที่เก่าสุดก่อน
    const steamLeft = Math.min(f.left(), 30);
    if (steamLeft > 0) {
      const due = (
        await db
          .prepare(
            `SELECT g.id, g.steam_appid FROM games g LEFT JOIN game_external e ON e.game_id = g.id
             WHERE g.steam_appid IS NOT NULL AND g.is_affiliate = 0 AND (e.steam_at IS NULL OR e.steam_at < ?)
             ORDER BY coalesce(e.steam_at, 0) LIMIT ?`,
          )
          .bind(now - STEAM_EVERY_MS, steamLeft)
          .all<{ id: string; steam_appid: number }>()
      ).results;
      const ups: D1PreparedStatement[] = [];
      for (const g of due) {
        try {
          const r = await f(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${g.steam_appid}`);
          const n = r.ok ? parseSteamPlayers(await r.json()) : null;
          ups.push(
            db
              .prepare(
                `INSERT INTO game_external (game_id, steam_players, steam_at) VALUES (?, ?, ?)
                 ON CONFLICT (game_id) DO UPDATE SET steam_players = coalesce(excluded.steam_players, game_external.steam_players), steam_at = excluded.steam_at`,
              )
              .bind(g.id, n, now),
          );
          if (n !== null) rep.steam++;
        } catch (e) {
          if (e instanceof BudgetExceeded) break;
          rep.errors.push("steam_fetch");
        }
      }
      if (ups.length) await db.batch(ups);
    }
  } catch (e) {
    rep.errors.push(e instanceof Error ? e.message : "ingest_error");
  }
  rep.fetches = f.used();
  return rep;
}
