/**
 * การแจ้งเตือน push (#esport-discordlike PR-A)
 * - ขอสิทธิ์เฉพาะหลังผู้ใช้กดเท่านั้น (ฝั่ง client) · iPhone ต้องติดตั้งแอปก่อน
 * - แจ้ง: DM/กลุ่ม (ทุกข้อความ) · ห้องเซิร์ฟเวอร์ (เฉพาะ @แท็ก) · คำขอเพื่อน · สายเข้า
 * - ปิดเสียงต่อแชท · ซ่อนข้อความบนจอล็อก · ไม่แสดงรูป
 * - ไม่แจ้ง: คนที่บล็อกกัน · วัยรุ่นที่ถูกแท็กโดยคนแปลกหน้า · คนที่เปิดห้องนั้นอยู่ (หน้าแสดงอยู่จริง ไม่ใช่จอดับ)
 * - #arena-call-push: เปิด/ปิด สายเข้า · ข้อความ แยกกัน · ข้อความในแจ้งเตือนตามภาษาของผู้รับ · ห้องส่วนตัว (DM/กลุ่ม) ส่งแค่ข้อความสั้น
 *   subscription จำ origin ที่สมัคร (เฟส 2: shell app.aaiixz.com ส่งมาผูก) → ลิงก์ในแจ้งเตือนชี้กลับ arena เสมอ
 */
import { isLocale, type Locale } from "@/i18n/dict";
import { loadLocale } from "@/i18n/load";
import { areFriends, ageGroupOf, isBlockedBetween, requireUser, roomAccess } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import type { Env } from "../env";
import { invalid } from "../errors";
import { allowedEndpoint, sendPush } from "../push/webpush";
import type { UI } from "@/i18n/ui";
import { withBase } from "@/lib/base-path";
import { navConfig } from "@/lib/shell-nav";

export const MAX_SUBS_PER_USER = 10;
/** ต่อรอบ alarm/คำขอ: ≤ 40 การส่ง (เพดาน subrequest ของ Workers Free = 50) */
export const PUSH_BUDGET = 40;

export function pushKeys(env: Env) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export async function pushStatus(ctx: Ctx) {
  const uid = requireUser(ctx);
  const keys = pushKeys(ctx.env);
  const [subs, prefs] = await Promise.all([
    first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?", uid),
    first<{ hide_content: number; calls: number; msgs: number }>(ctx.db, "SELECT hide_content, calls, msgs FROM push_prefs WHERE user_id = ?", uid),
  ]);
  return {
    enabled: !!keys,
    publicKey: keys?.publicKey ?? null,
    devices: subs?.n ?? 0,
    hide_content: prefs?.hide_content === 1,
    calls: prefs ? prefs.calls === 1 : true,
    msgs: prefs ? prefs.msgs === 1 : true,
  };
}

/** origin ที่สมัครได้: arena เอง + PUSH_EXTRA_ORIGINS (production: https://app.aaiixz.com · #arena-phase4-chat) */
export function pushOrigin(env: Env, origin: string | null, self: string): string | null {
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
  /** call = สายเข้า (ค้างจนกด · สั่นแบบโทร · ปุ่มรับ/ปฏิเสธ) · call_end = แทนที่ด้วย "สายที่ไม่ได้รับ" */
  kind?: "call" | "call_end";
  /** tag ของแจ้งเตือน (ค่าเริ่มต้น = ห้อง) · สาย = call-<id> */
  tag?: string;
  /** ข้อความตามภาษาผู้รับ (title/body/ปุ่ม) */
  text?: (L: PushText) => { title?: string; body?: string; answer?: string; decline?: string };
  /** สายเข้า: ข้อมูลให้ปุ่มปฏิเสธในแจ้งเตือน */
  call?: { room: string; id: string };
  /** call_end: รับแล้ว/ไม่ได้รับ */
  ended?: "answered" | "missed";
  /** origin ของ arena (ทำลิงก์เต็มให้ subscription จาก origin อื่น) */
  site?: string;
}

/** ห้องส่วนตัว (DM/กลุ่ม): แจ้งเตือนแสดงแค่ข้อความสั้น */
export const PRIVATE_SNIPPET = 60;
export function snippet(room: string | undefined, body: string): string {
  const max = room?.startsWith("dm:") ? PRIVATE_SNIPPET : 140;
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}

const texts = new Map<Locale, PushText>();
async function textFor(locale: string | null): Promise<PushText> {
  const l: Locale = locale && isLocale(locale) ? locale : "th";
  if (!texts.has(l)) texts.set(l, (await loadLocale(l)).u.pushN);
  return texts.get(l)!;
}

/** ส่งจริง: ใช้ ≤ budget การส่ง · คืนจำนวนที่ใช้ไป · 404/410 = ลบ subscription */
export async function deliver(env: Env, job: PushJob, budget = PUSH_BUDGET, f: typeof fetch = fetch, now = Date.now()): Promise<number> {
  const keys = pushKeys(env);
  if (!keys || !job.users.length || budget <= 0) return 0;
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
  const gone: string[] = [];
  const ok: string[] = [];
  for (const s of subs) {
    // ไม่แสดงรูป · ซ่อนข้อความบนจอล็อกได้ · ข้อความตามภาษาผู้รับ
    const L = job.text ? job.text(await textFor(s.locale)) : {};
    const title = L.title ?? job.title;
    const body = snippet(job.room, L.body ?? job.body);
    const path = withBase(job.url); // หน้าแชทอยู่ใต้ /chat (#arena-chat-same-origin)
    // สมัครจาก origin ของ shell (app.aaiixz.com) = แชทอยู่ที่ app.aaiixz.com/chat แล้ว → เปิดในแอปเดียวกัน ไม่เด้งไป arena (หน้าต่างซ้อน)
    const url = s.origin && s.origin === navConfig(env).shell ? s.origin + path : s.origin && job.site ? job.site + path : path;
    const payload = {
      title: s.hide ? "AaiixZ Arena" : title,
      body: s.hide ? (job.kind === "call" ? (L.title ?? "") : "") : body,
      url,
      tag: job.tag ?? job.room ?? job.url,
      hidden: !!s.hide,
      kind: job.kind,
      actions: job.kind === "call" ? { answer: L.answer ?? "✅", decline: L.decline ?? "❌" } : undefined,
      call: job.call,
      ended: job.ended,
    };
    try {
      const st = await sendPush(f, s, payload, keys, { ttl: job.ttl, urgency: job.urgent ? "high" : "normal", topic: job.room?.replace(/[^A-Za-z0-9]/g, "") });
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
  return subs.length;
}
