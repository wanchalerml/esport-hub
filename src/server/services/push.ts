/**
 * การแจ้งเตือน push (#esport-discordlike PR-A)
 * - ขอสิทธิ์เฉพาะหลังผู้ใช้กดเท่านั้น (ฝั่ง client) · iPhone ต้องติดตั้งแอปก่อน
 * - แจ้ง: DM/กลุ่ม (ทุกข้อความ) · ห้องเซิร์ฟเวอร์ (เฉพาะ @แท็ก) · คำขอเพื่อน · สายเข้า
 * - ปิดเสียงต่อแชท · ซ่อนข้อความบนจอล็อก · ไม่แสดงรูป
 * - ไม่แจ้ง: คนที่บล็อกกัน · วัยรุ่นที่ถูกแท็กโดยคนแปลกหน้า · คนที่เปิดห้องนั้นอยู่ (หน้าแสดงอยู่จริง ไม่ใช่จอดับ)
 * - #arena-call-push: เปิด/ปิด สายเข้า · ข้อความ แยกกัน · ข้อความในแจ้งเตือนตามภาษาของผู้รับ · ห้องส่วนตัว (DM/กลุ่ม) ส่งแค่ข้อความสั้น
 *   subscription จำ origin ที่สมัคร (เฟส 2: shell app.aaiixz.com ส่งมาผูก) → ลิงก์ในแจ้งเตือนชี้กลับ arena เสมอ
 */
import { lastCallPush } from "./call-push-log";
import { isLocale, type Locale } from "@/i18n/dict";
import { loadLocale } from "@/i18n/load";
import { areFriends, ageGroupOf, isBlockedBetween, requireUser, roomAccess } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import type { Env } from "../env";
import { AppError, invalid } from "../errors";
import { allowedEndpoint, sendPush } from "../push/webpush";
import { fcmAccessToken, sendFcmDetailed, serviceAccount } from "../push/fcm";
import { safeEqual, sha256 } from "../auth/crypto";
import type { UI } from "@/i18n/ui";
import { APP_NAME } from "@/lib/logo";
import { withBase } from "@/lib/base-path";
import { parsePreview, pushLabel, pushType, type PushType } from "@/lib/chat-preview";
import { stickerWord } from "@/stickers/three-d";
import { navConfig } from "@/lib/shell-nav";
import { isExtraWebOrigin } from "@/lib/web-origins";

export const MAX_SUBS_PER_USER = 10;
/** ต่อรอบ alarm/คำขอ: ≤ 40 การส่ง (เพดาน subrequest ของ Workers Free = 50) */
export const PUSH_BUDGET = 40;

export function pushKeys(env: Env) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

/** #call-push-fcm: service account ของ FCM (secret FCM_SERVICE_ACCOUNT) · ไม่มี/ผิดรูป = null (ข้าม FCM เงียบ ๆ) */
export const fcmAccount = (env: Env) => serviceAccount(env.FCM_SERVICE_ACCOUNT);
/** มีช่องทางส่งแจ้งเตือนอย่างน้อย 1 ทาง (web push หรือ FCM) */
export const pushOn = (env: Env) => !!pushKeys(env) || !!fcmAccount(env);

export async function pushStatus(ctx: Ctx) {
  const uid = requireUser(ctx);
  const keys = pushKeys(ctx.env);
  const [subs, prefs] = await Promise.all([
    first<{ n: number; app: number }>(ctx.db, "SELECT count(*) AS n, count(CASE WHEN origin = ? THEN 1 END) AS app FROM push_subscriptions WHERE user_id = ?", navConfig(ctx.env).shell, uid),
    first<{ hide_content: number; calls: number; msgs: number }>(ctx.db, "SELECT hide_content, calls, msgs FROM push_prefs WHERE user_id = ?", uid),
  ]);
  return {
    enabled: !!keys,
    publicKey: keys?.publicKey ?? null,
    devices: subs?.n ?? 0,
    /** #notify-contract-v2 ข้อ 7: เครื่องที่สมัครผ่านแอป app.aaiixz.com (SW ของแอป) → arena.aaiixz.com ชวนย้ายแจ้งเตือนไปที่แอป */
    app_devices: subs?.app ?? 0,
    hide_content: prefs?.hide_content === 1,
    calls: prefs ? prefs.calls === 1 : true,
    msgs: prefs ? prefs.msgs === 1 : true,
    /** #push-skip-reason: ผลการตัดสินใจ push สายเข้าครั้งล่าสุดของบัญชีนี้ (null = ยังไม่มีสาย) · contract: docs/fcm-contract.md */
    lastCallPush: await lastCallPush(ctx.db, uid),
  };
}

/** origin ที่สมัครได้: arena เอง + PUSH_EXTRA_ORIGINS (production: https://app.aaiixz.com · #arena-phase4-chat) */
export function pushOrigin(env: Env, origin: string | null, self: string): string | null {
  // #notify-contract-v2 ข้อ 5: สมัครจาก app.aaiixz.com/chat (SW ของแอป) → จำ origin ไว้ทำลิงก์เต็ม https://app.aaiixz.com/chat/...
  if (origin && origin === navConfig(env).shell) return origin;
  // #chat-domain: สมัครที่ chat.aaiixz.com → จำไว้ (ลิงก์ในแจ้งเตือนเปิดที่ chat · ใช้แยกเครื่องตอนย้ายโดเมน) · arena = null เหมือนเดิม
  if (origin && origin === self && isExtraWebOrigin(env, origin)) return origin;
  if (!origin || origin === self) return null;
  const extra = (env.PUSH_EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return origin;
  throw invalid("invalid_origin");
}

export async function subscribe(ctx: Ctx, input: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }, origin: string | null = null) {
  const uid = requireUser(ctx);
  const endpoint = String(input.endpoint ?? "");
  const p256dh = String(input.keys?.p256dh ?? "");
  const auth = String(input.keys?.auth ?? "");
  if (!allowedEndpoint(endpoint)) throw invalid("invalid_endpoint");
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) throw invalid("invalid_keys");
  const now = ctx.now();
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, origin) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at, origin = excluded.origin`,
      )
      .bind(crypto.randomUUID(), uid, endpoint, p256dh, auth, now, origin),
    // อุปกรณ์เกินเพดาน → ลบอันเก่าสุด
    ctx.db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN
         (SELECT id FROM push_subscriptions WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ${MAX_SUBS_PER_USER})`,
      )
      .bind(uid),
  ]);
  return pushStatus(ctx);
}

export async function unsubscribe(ctx: Ctx, endpoint: string) {
  const uid = requireUser(ctx);
  await run(ctx.db, "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?", uid, endpoint);
  return pushStatus(ctx);
}

export async function setHideContent(ctx: Ctx, hide: boolean) {
  return setPrefs(ctx, { hide_content: hide });
}

/** ตั้งค่าแจ้งเตือน (ส่งเฉพาะช่องที่เปลี่ยน) */
export async function setPrefs(ctx: Ctx, p: { hide_content?: boolean; calls?: boolean; msgs?: boolean }) {
  const uid = requireUser(ctx);
  const cur = await pushStatus(ctx);
  const v = (x: boolean | undefined, d: boolean) => ((typeof x === "boolean" ? x : d) ? 1 : 0);
  await run(
    ctx.db,
    `INSERT INTO push_prefs (user_id, hide_content, calls, msgs, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET hide_content = excluded.hide_content, calls = excluded.calls, msgs = excluded.msgs, updated_at = excluded.updated_at`,
    uid,
    v(p.hide_content, cur.hide_content),
    v(p.calls, cur.calls),
    v(p.msgs, cur.msgs),
    ctx.now(),
  );
  return pushStatus(ctx);
}

/** ปิดเสียงแชท: minutes = null → ตลอด · false → เลิกปิด */
export async function setMute(ctx: Ctx, room: string, minutes: number | null | false) {
  const uid = requireUser(ctx);
  if (!(await roomAccess(ctx.db, uid, room))) throw invalid("room_forbidden");
  if (minutes === false) await run(ctx.db, "DELETE FROM chat_mutes WHERE user_id = ? AND room = ?", uid, room);
  else {
    if (minutes !== null && (!Number.isFinite(minutes) || minutes < 1 || minutes > 60 * 24 * 365)) throw invalid("invalid_minutes");
    await run(
      ctx.db,
      "INSERT INTO chat_mutes (user_id, room, until, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, room) DO UPDATE SET until = excluded.until",
      uid,
      room,
      minutes === null ? null : ctx.now() + minutes * 60_000,
      ctx.now(),
    );
  }
  return { muted: minutes !== false };
}

export async function isMuted(ctx: Ctx, room: string) {
  const uid = requireUser(ctx);
  const r = await first<{ until: number | null }>(ctx.db, "SELECT until FROM chat_mutes WHERE user_id = ? AND room = ?", uid, room);
  return !!r && (r.until === null || r.until > ctx.now());
}

const MENTION_RE = /(?:^|[^\w@])@([a-z0-9_]{3,24})\b/gi;
export function mentionsIn(text: string | null): string[] {
  if (!text) return [];
  return [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[1].toLowerCase()))].slice(0, 10);
}

/**
 * ผู้รับแจ้งเตือนของข้อความในห้อง — DM/กลุ่ม: ทุกคนยกเว้นผู้ส่ง · ห้องเซิร์ฟเวอร์: เฉพาะคนที่ถูก @แท็ก และเข้าห้องนั้นได้
 * ตัด: บล็อกกัน · วัยรุ่นที่ถูกแท็กโดยคนแปลกหน้า (ไม่ใช่เพื่อน) · ปิดเสียงแชท (ทำใน deliver)
 */
export async function messageRecipients(db: D1Database, room: string, authorId: string, content: string | null, now = Date.now()): Promise<string[]> {
  const [kind, id] = room.split(":");
  let ids: string[] = [];
  if (kind === "dm") {
    ids = (await all<{ user_id: string }>(db, "SELECT user_id FROM dm_members WHERE thread_id = ? AND user_id <> ?", id, authorId)).map((r) => r.user_id);
  } else if (kind === "channel") {
    const names = mentionsIn(content);
    if (!names.length) return [];
    const rows = await all<{ id: string; birth_date: string | null }>(
      db,
      `SELECT p.id, p.birth_date FROM profiles p WHERE p.username IN (${names.map(() => "?").join(",")}) AND p.id <> ?`,
      ...names,
      authorId,
    );
    for (const r of rows) {
      if (!(await roomAccess(db, r.id, room))) continue;
      if (ageGroupOf(r.birth_date, now) !== "adult" && !(await areFriends(db, r.id, authorId))) continue;
      ids.push(r.id);
    }
  }
  const out: string[] = [];
  for (const uid of ids) if (!(await isBlockedBetween(db, uid, authorId))) out.push(uid);
  return out;
}

/** #msg-react: คนกดที่แจ้งเจ้าของข้อความได้ → id → ชื่อ (กติกาเดียวกับ messageRecipients: บล็อก · ผู้เยาว์กับคนแปลกหน้าในห้องเซิร์ฟเวอร์ · เจ้าของต้องยังเข้าห้องได้) */
export async function reactionNotifiers(db: D1Database, room: string, owner: string, from: string[], now = Date.now()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!(await roomAccess(db, owner, room))) return out;
  const o = await first<{ birth_date: string | null }>(db, "SELECT birth_date FROM profiles WHERE id = ?", owner);
  const guarded = room.startsWith("channel:") && ageGroupOf(o?.birth_date ?? null, now) !== "adult";
  const rows = await all<{ id: string; display_name: string | null; username: string | null }>(
    db,
    `SELECT p.id, p.display_name, p.username FROM profiles p WHERE p.id IN (SELECT value FROM json_each(?1)) AND p.id <> ?2
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?2 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?2))
       AND (?3 = 0 OR EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = min(p.id, ?2) AND f.user_b = max(p.id, ?2)))`,
    JSON.stringify(from),
    owner,
    guarded ? 1 : 0,
  );
  for (const r of rows) out.set(r.id, r.display_name || (r.username ? `@${r.username}` : APP_NAME));
  return out;
}

export type PushText = UI["pushN"];
export interface PushJob {
  users: string[];
  /** ห้องที่เกี่ยวข้อง (ใช้ตรวจปิดเสียง + tag แทนที่การแจ้งเตือนเดิม) */
  room?: string;
  title: string;
  body: string;
  url: string;
  urgent?: boolean;
  ttl?: number;
  /** call = สายเข้า (ค้างจนกด · สั่นแบบโทร · ปุ่มรับ/ปฏิเสธ) · call_end = แทนที่ด้วย "สายที่ไม่ได้รับ" · ไม่ระบุ = ข้อความ (payload kind "message") */
  kind?: "call" | "call_end";
  /** tag ของแจ้งเตือน (ค่าเริ่มต้น = ห้อง) · สาย = call-<id> */
  tag?: string;
  /** ข้อความตามภาษาผู้รับ (title/body/ปุ่ม) */
  text?: (L: PushText, locale: string | null) => { title?: string; body?: string; answer?: string; decline?: string; caller?: string; callBack?: string };
  /** call_end พลาดสาย: ลิงก์ปุ่ม "โทรกลับ" (#call-ring-max) */
  callback?: string;
  /** สายเข้า: ข้อมูลให้ปุ่มปฏิเสธในแจ้งเตือน */
  call?: { room: string; id: string };
  /** call_end: รับแล้ว/ไม่ได้รับ */
  ended?: "answered" | "missed";
  /** origin ของ arena (ทำลิงก์เต็มให้ subscription จาก origin อื่น) */
  site?: string;
  /** #icon-badge-count-chat: id ข้อความ (payload mid · แอปต่อ tag เป็น 1 แจ้งเตือนต่อข้อความ) */
  mid?: string;
  /** จำนวนข้อความยังไม่อ่านของห้องนี้ของผู้รับ (DO นับจาก SQLite) · ไม่ส่ง = ห้องนี้นับ 1 */
  roomUnread?: (uid: string, since: number) => number;
  /** #msg-react: ไม่ใช่ข้อความใหม่ → เลขบนไอคอน = ยอดค้างจริง (ไม่บังคับ ≥ 1) · topic/collapse แยกจากห้อง (ไม่ไปแทนที่ push ข้อความที่ยังส่งไม่ถึง) */
  noUnread?: boolean;
  /** #notify-look: ชนิดข้อความ + ชื่อห้องเมื่อเป็นกลุ่ม/ห้องเซิร์ฟเวอร์ (data ptype · room_name ของ FCM) · ไม่มี = แอปแสดงแบบเดิม */
  ptype?: PushType | "alert";
  roomName?: string | null;
  /** ข้อความ: คนส่ง (data sender · icon ของ web push) ·
   *  #call-push-fcm (สาย): คนโทร · ชนิดสาย · หมดเวลาดัง (ms) — ใช้ใน data ของ FCM */
  from?: { id: string; name: string; avatar?: string | null };
  callKind?: "audio" | "video";
  exp?: number;
  /** call_end: เหตุผล (answered · declined · ended · timeout) */
  reason?: string;
  /** สายเข้ารอบส่งซ้ำ (~5 วิ) — FCM ส่งครั้งเดียว (แอปดังเองจนถึง exp · collapse call-<id>) */
  repeat?: boolean;
  /** #call-push-always: ส่งเฉพาะ FCM (แอป Android) ไม่ส่ง web push — สายเข้าตอนคนรับมีหน้าแชทเปิดอยู่ (หน้านั้นเด้งเองแล้ว) */
  fcmOnly?: boolean;
  /** สายทดสอบ (ปุ่ม "ทดสอบสายเข้า" · โทรหาตัวเอง) → payload test: true */
  test?: boolean;
  /** นับเครื่องที่ส่ง (web · fcm) และที่สำเร็จ */
  stats?: PushStats;
}
export type PushStats = { web: number; fcm: number; ok: number; /** #fcm-send-error-visible: รหัสผลที่ไม่ ok → จำนวนเครื่อง (รหัสอย่างเดียว) */ errors?: Record<string, number> };
/** นับรหัสข้อผิดพลาดของ FCM + log เฉพาะรหัส (ไม่มี token/ข้อความเต็ม/access token) */
function noteFcmError(stats: PushStats | undefined, code: string, n = 1, detail?: string) {
  // detail = ชื่อ field/key ที่ Google ชี้ (ผ่าน safeFcmDetail แล้ว) · log เท่านั้น ไม่เก็บใน stats
  console.log(`[fcm] send_error ${code} x${n}${detail ? ` ${detail}` : ""}`);
  if (stats) {
    const e = (stats.errors ??= {});
    e[code] = (e[code] ?? 0) + n;
  }
}

/** ห้องส่วนตัว (DM/กลุ่ม): แจ้งเตือนแสดงแค่ข้อความสั้น */
export const PRIVATE_SNIPPET = 60;
export function snippet(room: string | undefined, body: string): string {
  const max = room?.startsWith("dm:") ? PRIVATE_SNIPPET : 140;
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}

const texts = new Map<Locale, PushText>();
/** #sticker-auto-lang: push_outbox.content ของสติกเกอร์ = อักขระควบคุม + รหัส → คำบนสติกเกอร์ตามภาษาผู้รับตอนส่ง */
const STICKER_MARK = "\u0001stk:";
export const stickerPush = (id: string): string => STICKER_MARK + id;
/** #notify-look (issue #281): content ในคิว (รูปแบบเดียวกับรายการแชท) → คำตามภาษาผู้รับ + ชนิด · ข้อความที่คนพิมพ์เอง = ตามที่พิมพ์ */
export function messagePush(content: string | null, name = ""): Required<Pick<PushJob, "body" | "text" | "ptype">> {
  if (content?.startsWith(STICKER_MARK)) {
    const id = content.slice(STICKER_MARK.length);
    return {
      body: "🙂",
      ptype: "sticker",
      text: (L, locale) => {
        const w = stickerWord(id, locale ?? "th"); // ไม่มีภาษาในโปรไฟล์ = ไทย เหมือน textFor
        return { body: w ? `${L.pSticker} · ${w}` : L.pSticker };
      },
    };
  }
  const p = parsePreview(content ?? "");
  return { body: p.kind === "text" ? p.text : (content ?? ""), ptype: pushType(p), text: (L) => ({ body: pushLabel(p, L, name) }) };
}

/** รูปคนส่ง: path ของเรา (เติม origin ให้แอป) หรือรูป Google ที่เจ้าตัวเลือกใช้เท่านั้น · ยาวผิดปกติ = ไม่ส่ง (data ของ FCM ≤ 4 KB) */
const AVATAR_MAX = 300;
function avatarUrl(a: string | null | undefined, origin: string | null): string | null {
  if (!a || a.length > AVATAR_MAX) return null;
  if (a.startsWith("https://")) return a;
  return a.startsWith("/") && !a.startsWith("//") ? (origin ?? "") + a : null;
}

async function textFor(locale: string | null): Promise<PushText> {
  const l: Locale = locale && isLocale(locale) ? locale : "th";
  if (!texts.has(l)) texts.set(l, (await loadLocale(l)).u.pushN);
  return texts.get(l)!;
}

/** ลิงก์ในแจ้งเตือน: หน้าแชทอยู่ใต้ /chat · สมัครจาก app.aaiixz.com = https://app.aaiixz.com/chat/... (เปิดในแอปเดียวกัน) · สมัครจาก chat.aaiixz.com = https://chat.aaiixz.com/chat/... (#chat-domain · เทียบรายการคงที่) · origin อื่นใน PUSH_EXTRA_ORIGINS = ลิงก์เต็มของ arena · ที่เหลือ = path */
export function pushUrl(env: Env, origin: string | null, url: string, site?: string): string {
  const path = withBase(url);
  if (origin && (origin === navConfig(env).shell || isExtraWebOrigin(env, origin))) return origin + path;
  return origin && site ? site + path : path;
}

/**
 * badge ของแจ้งเตือนข้อความ = ยอดค้างจริง (ค่าเต็ม ไม่ใช่ +1 · Topic ต่อห้องแทนที่ข้อความที่ยังไม่ส่งได้ไม่ผิด)
 * ห้องของข้อความนี้ = จำนวนข้อความยังไม่อ่านจริง (roomUnread จาก DO · อย่างน้อย 1) · ห้องอื่นที่ยังไม่อ่าน = ห้องละ 1
 * (ชุดเดียวกับรายการแชท: DM/กลุ่ม + ห้องเซิร์ฟเวอร์ที่ติดตาม/ห้องแรก · เหมือน /api/unread ส่วนที่ไม่ได้นับละเอียด) · ไม่นับห้องที่ปิดเสียง/18+
 */
export async function unreadBadges(
  db: D1Database,
  users: string[],
  room: string,
  now: number,
  roomUnread?: (uid: string, since: number) => number,
  noUnread = false,
): Promise<Map<string, number>> {
  if (!users.length) return new Map();
  const muted = (r: string) => `EXISTS (SELECT 1 FROM chat_mutes m WHERE m.user_id = u.id AND m.room = ${r} AND (m.until IS NULL OR m.until > ?2))`;
  const rows = await all<{ id: string; n: number; since: number | null }>(
    db,
    `SELECT u.id,
       (SELECT count(*) FROM dm_threads t JOIN dm_members x ON x.thread_id = t.id AND x.user_id = u.id
          LEFT JOIN read_states r ON r.user_id = u.id AND r.room = 'dm:' || t.id
          WHERE t.last_message_at IS NOT NULL AND coalesce(t.last_author, '') <> u.id AND t.last_message_at > coalesce(r.last_read_at, 0)
            AND 'dm:' || t.id <> ?1 AND NOT ${muted("'dm:' || t.id")})
     + (SELECT count(*) FROM channels c JOIN members mb ON mb.server_id = c.server_id AND mb.user_id = u.id
          LEFT JOIN read_states r ON r.user_id = u.id AND r.room = 'channel:' || c.id
          WHERE c.nsfw = 0 AND c.last_message_at IS NOT NULL AND coalesce(c.last_author, '') <> u.id AND c.last_message_at > coalesce(r.last_read_at, 0)
            AND (EXISTS (SELECT 1 FROM room_follows f WHERE f.user_id = u.id AND f.room = 'channel:' || c.id)
                 OR c.position = (SELECT min(position) FROM channels c2 WHERE c2.server_id = c.server_id))
            AND 'channel:' || c.id <> ?1 AND NOT ${muted("'channel:' || c.id")}) AS n,
       (SELECT last_read_at FROM read_states WHERE user_id = u.id AND room = ?1) AS since
     FROM profiles u WHERE u.id IN (${users.map((_, i) => `?${i + 3}`).join(",")})`,
    room,
    now,
    ...users,
  );
  const here = (r: { id: string; since: number | null }) => (!room ? 0 : roomUnread ? Math.max(noUnread ? 0 : 1, roomUnread(r.id, r.since ?? 0)) : 1);
  return new Map(rows.map((r) => [r.id, Math.min(999, r.n + here(r))]));
}

/** #notify-contract-v2 ข้อ 6: push ทดสอบ 1 อันไปที่ subscription ของบัญชีตัวเอง · เว้น ≥ 12 วิ ต่อเครื่อง */
export const PUSH_TEST_GAP_MS = 12_000;
export async function sendTestPush(ctx: Ctx, endpoint: string, f: typeof fetch = fetch): Promise<{ sent: boolean; gone?: boolean }> {
  const uid = requireUser(ctx);
  const keys = pushKeys(ctx.env);
  if (!keys) throw invalid("push_disabled");
  const s = await first<{ id: string; endpoint: string; p256dh: string; auth: string; origin: string | null; last_test_at: number | null; locale: string | null }>(
    ctx.db,
    `SELECT s.id, s.endpoint, s.p256dh, s.auth, s.origin, s.last_test_at, coalesce(p.ui_locale, p.locale) AS locale
     FROM push_subscriptions s LEFT JOIN profiles p ON p.id = s.user_id WHERE s.user_id = ? AND s.endpoint = ?`,
    uid,
    String(endpoint ?? ""),
  );
  if (!s) throw new AppError("not_found", 404);
  const now = ctx.now();
  if (s.last_test_at && now - s.last_test_at < PUSH_TEST_GAP_MS) throw new AppError("rate_limited", 429);
  await run(ctx.db, "UPDATE push_subscriptions SET last_test_at = ? WHERE id = ?", now, s.id);
  const L = await textFor(s.locale);
  const payload = { title: "AaiixZ Chat", body: L.test ?? "✓", url: pushUrl(ctx.env, s.origin, "/home", ctx.env.SITE_URL ? new URL(ctx.env.SITE_URL).origin : undefined), tag: "push-test", kind: "test", hidden: false };
  const st = await sendPush(f, s, payload, keys, { ttl: 60, urgency: "high" });
  if (st === 404 || st === 410) {
    await run(ctx.db, "DELETE FROM push_subscriptions WHERE id = ?", s.id);
    return { sent: false, gone: true };
  }
  if (st >= 200 && st < 300) await run(ctx.db, "UPDATE push_subscriptions SET last_ok_at = ? WHERE id = ?", now, s.id);
  return { sent: st >= 200 && st < 300 };
}

/**
 * ส่งจริง: ใช้ ≤ budget การส่ง · คืนจำนวนที่ใช้ไป
 * web push (VAPID) ก่อน แล้ว FCM (#call-push-fcm · แอป Android) ด้วยงบที่เหลือ · ช่องทางไหนไม่ได้ตั้งค่า = ข้าม
 */
export async function deliver(env: Env, job: PushJob, budget = PUSH_BUDGET, f: typeof fetch = fetch, now = Date.now()): Promise<number> {
  if (!job.users.length || budget <= 0) return 0;
  const keys = pushKeys(env);
  let used = keys && !job.fcmOnly ? await deliverWeb(env, keys, job, budget, f, now) : 0;
  const sa = fcmAccount(env);
  if (sa && budget - used > 1) used += await deliverFcm(env, sa, job, budget - used, f, now);
  return used;
}

/** web push: 404/410 = ลบ subscription */
async function deliverWeb(env: Env, keys: NonNullable<ReturnType<typeof pushKeys>>, job: PushJob, budget: number, f: typeof fetch, now: number): Promise<number> {
  const users = job.users.slice(0, 100);
  // เปิด/ปิดแยก: สาย (call/call_end) · ข้อความ (อื่น ๆ)
  const prefCol = job.kind ? "calls" : "msgs";
  const subs = await all<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string; hide: number | null; origin: string | null; locale: string | null }>(
    env.DB,
    `SELECT s.id, s.user_id, s.endpoint, s.p256dh, s.auth, s.origin, pp.hide_content AS hide, coalesce(p.ui_locale, p.locale) AS locale
     FROM push_subscriptions s LEFT JOIN push_prefs pp ON pp.user_id = s.user_id LEFT JOIN profiles p ON p.id = s.user_id
     WHERE s.user_id IN (${users.map(() => "?").join(",")})
       AND coalesce(pp.${prefCol}, 1) = 1
       AND NOT EXISTS (SELECT 1 FROM chat_mutes m WHERE m.user_id = s.user_id AND m.room = ? AND (m.until IS NULL OR m.until > ?))
     LIMIT ?`,
    ...users,
    job.room ?? "",
    now,
    budget,
  );
  // #notify-contract-v2 ข้อ 5 + #icon-badge-count-chat: เลขบนไอคอน = ยอดค้างจริง (ไม่นับห้องที่ปิดเสียง) — ข้อความเท่านั้น · query เดียวต่อรอบ
  const badges = job.kind || !subs.length ? new Map<string, number>() : await unreadBadges(env.DB, [...new Set(subs.map((s) => s.user_id))], job.room ?? "", now, job.roomUnread, job.noUnread);
  const gone: string[] = [];
  const ok: string[] = [];
  for (const s of subs) {
    // ไม่แสดงรูป · ซ่อนข้อความบนจอล็อกได้ · ข้อความตามภาษาผู้รับ
    const L = job.text ? job.text(await textFor(s.locale), s.locale) : {};
    const title = L.title ?? job.title;
    const body = snippet(job.room, L.body ?? job.body);
    const url = pushUrl(env, s.origin, job.url, job.site);
    const payload = {
      title: s.hide ? "AaiixZ Chat" : title,
      body: s.hide ? (job.kind === "call" ? (L.title ?? "") : "") : body,
      url,
      tag: job.tag ?? job.room ?? job.url,
      hidden: !!s.hide,
      kind: job.kind ?? "message",
      badge: job.kind ? undefined : badges.get(s.user_id),
      // #notify-look: รูปคนส่ง/คนโทรแทนโลโก้ · ซ่อนเนื้อหา = โลโก้เหมือนเดิม
      icon: s.hide ? undefined : (avatarUrl(job.from?.avatar, null) ?? undefined),
      // #icon-badge-count-chat: แอป/SW แสดง 1 แจ้งเตือนต่อข้อความ (tag ต่อห้อง + mid) สูงสุด 5/ห้อง · เปิดห้อง = ปิดของห้องนั้น
      room: job.kind ? undefined : job.room,
      mid: job.kind ? undefined : job.mid,
      actions: job.kind === "call" ? { answer: L.answer ?? "✅", decline: L.decline ?? "❌" } : job.callback ? { callback: L.callBack ?? "📞" } : undefined,
      callback: job.callback ? pushUrl(env, s.origin, job.callback, job.site) : undefined,
      call: job.call,
      ended: job.ended,
      test: job.test || undefined,
    };
    try {
      const st = await sendPush(f, s, payload, keys, { ttl: job.ttl, urgency: job.urgent ? "high" : "normal", topic: job.noUnread ? job.mid?.replace(/[^A-Za-z0-9]/g, "").slice(0, 32) : job.room?.replace(/[^A-Za-z0-9]/g, "") });
      if (st === 404 || st === 410) gone.push(s.id);
      else if (st >= 200 && st < 300) ok.push(s.id);
    } catch {
      // push service ล่ม = ข้าม รอบหน้าค่อยว่ากัน
    }
  }
  const stmts: D1PreparedStatement[] = [];
  if (gone.length) stmts.push(env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone));
  if (ok.length) stmts.push(env.DB.prepare(`UPDATE push_subscriptions SET last_ok_at = ? WHERE id IN (${ok.map(() => "?").join(",")})`).bind(now, ...ok));
  if (stmts.length) await env.DB.batch(stmts);
  if (job.stats) {
    job.stats.web += subs.length;
    job.stats.ok += ok.length;
  }
  return subs.length;
}

// ═════════════════════ #call-push-fcm: แอป Android (Capacitor · com.aaiixz.arena) ═════════════════════

export const MAX_FCM_PER_USER = 10;
/** วินาทีที่สายเข้าดังได้ (ตรง RING_TIMEOUT_MS ของ ChatRoom และ MAX_RING_MS ของหน้าแชท · #73 call-ring-max) */
export const FCM_CALL_TTL_S = 45;

/** #perm-state-report: อ่านฟิลด์เสริมของ POST /api/push/fcm · ผิดชนิด/ไม่รู้จัก = ข้าม (ไม่ throw) · perms ต้องมีอย่างน้อย 1 ข้อที่เป็น boolean/null ถึงจะเขียนทับ (ข้อที่ไม่ส่ง = null = ไม่รู้) */
export function parseFcmExtra(input: { perms?: unknown; androidSdk?: unknown; model?: unknown; project?: unknown }) {
  const sdk = typeof input.androidSdk === "number" && Number.isInteger(input.androidSdk) && input.androidSdk >= 1 && input.androidSdk <= 99 ? input.androidSdk : null;
  const model = typeof input.model === "string" && input.model.trim().length >= 1 && input.model.length <= 80 && !/[\u0000-\u001f]/.test(input.model) ? input.model.trim() : null;
  let perms: { notif: number | null; fullScreen: number | null; battery: number | null; sound: number | null } | null = null;
  const raw = input.perms;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    const bit = (v: unknown) => (v === true ? 1 : v === false ? 0 : null);
    const known = ["notif", "fullScreen", "battery", "sound"].some((k) => typeof r[k] === "boolean" || r[k] === null);
    if (known) perms = { notif: bit(r.notif), fullScreen: bit(r.fullScreen), battery: bit(r.battery), sound: bit(r.sound) };
  }
  // #apk-project-check: FirebaseApp options.projectId ของ APK · a-z0-9- ≤ 64 · ไม่มี/ผิดรูป = null (แอปรุ่นเก่าไม่พัง)
  const project = typeof input.project === "string" && /^[a-z0-9-]{1,64}$/.test(input.project) ? input.project : null;
  return { sdk, model, perms, project };
}

/** POST /api/push/fcm {token, app, ver, perms?, androidSdk?, model?} · token เดิมของผู้ใช้อื่น (เครื่องเดียวกันเปลี่ยนบัญชี) = ย้ายมาเป็นของผู้ใช้นี้ · เกิน 10 เครื่อง = ลบอันเก่าสุด */
export async function registerFcm(ctx: Ctx, input: { token?: unknown; app?: unknown; ver?: unknown; perms?: unknown; androidSdk?: unknown; model?: unknown; project?: unknown }) {
  const uid = requireUser(ctx);
  const token = typeof input.token === "string" ? input.token : "";
  const app = typeof input.app === "string" ? input.app : "";
  const ver = input.ver == null || input.ver === "" ? null : typeof input.ver === "string" ? input.ver : "\0";
  if (!/^[A-Za-z0-9_:.-]{20,4096}$/.test(token)) throw invalid("invalid_token");
  if (app.length > 100 || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(app)) throw invalid("invalid_app");
  if (ver !== null && !/^[A-Za-z0-9._+-]{1,40}$/.test(ver)) throw invalid("invalid_ver");
  const now = ctx.now();
  // #perm-state-report: ฟิลด์เสริม (perms/androidSdk/model) ผิดรูป/ไม่รู้จัก = ข้ามเงียบ ๆ ไม่ทำให้ลงทะเบียนล้ม
  const extra = parseFcmExtra(input);
  const stmts: D1PreparedStatement[] = [
    ctx.db
      .prepare(
        `INSERT INTO fcm_tokens (id, user_id, token, app, ver, created_at, updated_at, android_sdk, model, apk_project) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, app = excluded.app, ver = excluded.ver, updated_at = excluded.updated_at,
           android_sdk = coalesce(excluded.android_sdk, android_sdk), model = coalesce(excluded.model, model), apk_project = coalesce(excluded.apk_project, apk_project)`,
      )
      .bind(crypto.randomUUID(), uid, token, app, ver, now, now, extra.sdk, extra.model, extra.project),
    ctx.db
      .prepare(
        `DELETE FROM fcm_tokens WHERE user_id = ?1 AND id NOT IN
         (SELECT id FROM fcm_tokens WHERE user_id = ?1 ORDER BY updated_at DESC, created_at DESC LIMIT ${MAX_FCM_PER_USER})`,
      )
      .bind(uid),
  ];
  if (extra.perms) {
    const p = extra.perms;
    stmts.splice(1, 0, ctx.db.prepare("UPDATE fcm_tokens SET perm_notif = ?, perm_full_screen = ?, perm_battery = ?, perm_sound = ?, perms_at = ? WHERE token = ? AND user_id = ?").bind(p.notif, p.fullScreen, p.battery, p.sound, now, token, uid));
  }
  await ctx.db.batch(stmts);
  return { ok: true, enabled: !!fcmAccount(ctx.env) };
}

/** DELETE /api/push/fcm {token} (ออกจากระบบ/ปิดแจ้งเตือนในแอป) · ลบได้เฉพาะ token ของตัวเอง */
export async function unregisterFcm(ctx: Ctx, token: unknown) {
  const uid = requireUser(ctx);
  await run(ctx.db, "DELETE FROM fcm_tokens WHERE user_id = ? AND token = ?", uid, typeof token === "string" ? token : "");
  return { ok: true };
}

/**
 * ส่ง FCM ตามกติกาเดียวกับ web push: เปิด/ปิด สาย·ข้อความ (push_prefs) · ปิดเสียงห้อง · ซ่อนข้อความบนจอล็อก · ภาษาผู้รับ · ไม่ส่งรูป (ยกเว้นรูปโปรไฟล์คนโทรเมื่อไม่ซ่อน)
 * data-only (ทุกค่าเป็น string) · สาย = HIGH TTL 45 วิ collapse call-<id> · ข้อความ = TTL/ด่วนตามงาน collapse ห้อง
 * ใช้ ≤ budget: 1 (ขอ access token · cache แล้วไม่ยิง) + 1 ต่อเครื่อง · token ตาย = ลบ
 */
async function deliverFcm(env: Env, sa: NonNullable<ReturnType<typeof fcmAccount>>, job: PushJob, budget: number, f: typeof fetch, now: number): Promise<number> {
  if (job.repeat) return 0;
  const users = job.users.slice(0, 100);
  const prefCol = job.kind ? "calls" : "msgs";
  const rows = await all<{ id: string; user_id: string; token: string; hide: number | null; locale: string | null }>(
    env.DB,
    `SELECT t.id, t.user_id, t.token, pp.hide_content AS hide, coalesce(p.ui_locale, p.locale) AS locale
     FROM fcm_tokens t LEFT JOIN push_prefs pp ON pp.user_id = t.user_id LEFT JOIN profiles p ON p.id = t.user_id
     WHERE t.user_id IN (${users.map(() => "?").join(",")})
       AND coalesce(pp.${prefCol}, 1) = 1
       AND NOT EXISTS (SELECT 1 FROM chat_mutes m WHERE m.user_id = t.user_id AND m.room = ? AND (m.until IS NULL OR m.until > ?))
     LIMIT ?`,
    ...users,
    job.room ?? "",
    now,
    budget - 1,
  );
  if (!rows.length) return 0;
  const access = await fcmAccessToken(sa, f, now).catch(() => null);
  if (!access) {
    // ไม่ได้ access token (กุญแจ/สิทธิ์ผิด · ต่อ Google ไม่ได้) = ทุกเครื่องส่งไม่ได้ · เดิมเงียบ
    if (job.stats) job.stats.fcm += rows.length;
    noteFcmError(job.stats, "no_access_token", rows.length);
    return 1;
  }
  const badges = job.kind ? new Map<string, number>() : await unreadBadges(env.DB, [...new Set(rows.map((r) => r.user_id))], job.room ?? "", now, job.roomUnread, job.noUnread);
  // แอป Android เปิดหน้าแชทใต้ shell (app.aaiixz.com/chat/...) เหมือน subscription ที่สมัครจากแอป
  const shell = navConfig(env).shell;
  const url = pushUrl(env, shell, job.url, job.site);
  const avatar = shell || job.from?.avatar?.startsWith("https://") ? avatarUrl(job.from?.avatar, shell) : null;
  const gone: string[] = [];
  const ok: string[] = [];
  for (const r of rows) {
    const L = job.text ? job.text(await textFor(r.locale), r.locale) : {};
    const title = L.title ?? job.title;
    const body = snippet(job.room, L.body ?? job.body);
    const hide = !!r.hide;
    const data: Record<string, string> = {
      t: job.kind ?? "message",
      title: hide ? "AaiixZ Chat" : title,
      body: hide ? (job.kind === "call" ? (L.title ?? "") : "") : body,
      url,
      tag: job.tag ?? job.room ?? job.url,
      hidden: hide ? "1" : "0",
    };
    if (job.kind === "call" && job.call) {
      Object.assign(data, {
        callId: job.call.id,
        room: job.call.room,
        // ชื่อคนโทรเห็นบนจอล็อกเท่ากับ web push (หัวข้อ "สายเข้าจาก ...") · รูปโปรไฟล์ส่งเฉพาะคนที่ไม่ได้ซ่อนข้อความ
        // #call-fcm-reserved-key: ห้ามใช้ key "from" (คำสงวนของ FCM → 400 INVALID_ARGUMENT ทุกสาย) → "caller"
        caller: JSON.stringify({ id: job.from?.id ?? "", name: L.caller ?? job.from?.name ?? "", avatar: hide ? null : avatar }),
        kind: job.callKind ?? "audio",
        exp: String(job.exp ?? now + FCM_CALL_TTL_S * 1000),
        answer: L.answer ?? "✅",
        decline: L.decline ?? "❌",
      });
    } else if (job.kind === "call_end") {
      Object.assign(data, { callId: job.call?.id ?? job.tag?.replace(/^call-/, "") ?? "", reason: job.reason ?? job.ended ?? "ended", ended: job.ended ?? "missed" });
    } else {
      if (job.room) data.room = job.room;
      if (job.mid) data.mid = job.mid;
      const b = badges.get(r.user_id);
      if (b !== undefined) data.badge = String(b);
    }
    // #notify-look (คู่กับ arena-superapp): คนส่ง · ห้อง · ชนิด — ซ่อนเนื้อหา = ไม่ส่งเลย · สายเข้ามี caller อยู่แล้ว
    if (!hide && job.kind !== "call") {
      if (job.from) data.sender = JSON.stringify({ id: job.from.id, name: job.from.name, avatar });
      if (job.roomName) data.room_name = job.roomName;
      if (job.ptype) data.ptype = job.ptype;
    }
    if (job.test) data.test = "true";
    const isCall = job.kind === "call" || job.kind === "call_end";
    try {
      const out = await sendFcmDetailed(f, sa, access, r.token, {
        data,
        ttl: job.kind === "call" ? FCM_CALL_TTL_S : (job.ttl ?? 86400),
        collapseKey: isCall ? job.tag : job.noUnread ? job.mid : job.room?.replace(/[^A-Za-z0-9:_-]/g, ""),
        high: isCall || !!job.urgent,
      });
      if (out.result === "gone") gone.push(r.id);
      else if (out.result === "ok") ok.push(r.id);
      if (out.result !== "ok") noteFcmError(job.stats, out.code ?? "error", 1, out.detail);
    } catch {
      // FCM ล่ม = ข้าม (แต่นับรหัส fetch_failed ให้เห็น)
      noteFcmError(job.stats, "fetch_failed");
    }
  }
  const stmts: D1PreparedStatement[] = [];
  if (gone.length) stmts.push(env.DB.prepare(`DELETE FROM fcm_tokens WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone));
  if (ok.length) stmts.push(env.DB.prepare(`UPDATE fcm_tokens SET last_ok_at = ? WHERE id IN (${ok.map(() => "?").join(",")})`).bind(now, ...ok));
  if (stmts.length) await env.DB.batch(stmts);
  if (job.stats) {
    job.stats.fcm += rows.length;
    job.stats.ok += ok.length;
  }
  return 1 + rows.length;
}

/**
 * #error-alert-chat-push: POST /api/push/alert (เซิร์ฟเวอร์ต่อเซิร์ฟเวอร์ · Arena Super Apps DEV)
 * Authorization: Bearer ALERT_PUSH_KEY (เทียบเวลาคงที่บน sha256) · ส่งทุกเครื่องของแอดมินแชท (app_admins)
 * Urgency high · ไม่สนการปิดแจ้งเตือนข้อความ/ปิดเสียงห้อง (เป็นแจ้งเตือนระบบ) · 404/410 = ลบ subscription · ≤ PUSH_BUDGET การส่ง/ครั้ง
 */
export interface AlertInput {
  title: string;
  body: string;
  url: string;
  tag: string;
}
export function parseAlert(x: unknown): AlertInput {
  const o = (x ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if (o.kind !== "alert") throw invalid("invalid_kind");
  const title = str(o.title, 120);
  const body = str(o.body, 400);
  const url = str(o.url, 300) || "/admin";
  const tag = str(o.tag, 64) || "alert";
  if (!title) throw invalid("invalid_title");
  // ลิงก์ในแอปเท่านั้น (path) — กันเปิดเว็บภายนอกจากแจ้งเตือน
  if (!/^\/(?!\/)[^\s]*$/.test(url)) throw invalid("invalid_url");
  if (!/^[A-Za-z0-9._:-]+$/.test(tag)) throw invalid("invalid_tag");
  return { title, body, url, tag };
}
export async function alertKeyOk(env: Env, header: string | null): Promise<boolean> {
  const key = env.ALERT_PUSH_KEY;
  const m = header?.match(/^Bearer (.+)$/);
  if (!key || key.length < 32 || !m) return false;
  // เทียบ hash ความยาวเท่ากันเสมอ = ไม่รั่วความยาว/ตำแหน่งที่ต่าง
  return safeEqual(await sha256(m[1]), await sha256(key));
}
export async function sendAlert(env: Env, a: AlertInput, f: typeof fetch = fetch, now = Date.now()): Promise<{ devices: number; sent: number; removed: number }> {
  const keys = pushKeys(env);
  if (!keys) throw new AppError("push_disabled", 503);
  const subs = await all<{ id: string; endpoint: string; p256dh: string; auth: string; origin: string | null }>(
    env.DB,
    "SELECT s.id, s.endpoint, s.p256dh, s.auth, s.origin FROM push_subscriptions s JOIN app_admins a ON a.user_id = s.user_id ORDER BY s.last_ok_at DESC LIMIT ?",
    PUSH_BUDGET,
  );
  const site = env.SITE_URL ? new URL(env.SITE_URL).origin : undefined;
  const gone: string[] = [];
  const ok: string[] = [];
  for (const s of subs) {
    const payload = { kind: "alert", title: a.title, body: a.body, url: pushUrl(env, s.origin, a.url, site), tag: a.tag, hidden: false };
    try {
      const st = await sendPush(f, s, payload, keys, { ttl: 3600, urgency: "high" });
      if (st === 404 || st === 410) gone.push(s.id);
      else if (st >= 200 && st < 300) ok.push(s.id);
    } catch {
      // push service ล่ม = ข้าม
    }
  }
  const stmts: D1PreparedStatement[] = [];
  if (gone.length) stmts.push(env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone));
  if (ok.length) stmts.push(env.DB.prepare(`UPDATE push_subscriptions SET last_ok_at = ? WHERE id IN (${ok.map(() => "?").join(",")})`).bind(now, ...ok));
  if (stmts.length) await env.DB.batch(stmts);
  return { devices: subs.length, sent: ok.length, removed: gone.length };
}
