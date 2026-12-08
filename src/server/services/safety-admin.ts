/**
 * งานแอดมินระบบด้านความปลอดภัย (#esport-safety): รายการคำหยาบ/โดเมนดำ, โค้ดเบต้า, waitlist, แจ้งบั๊ก, สรุป error
 */
import { requireAppAdmin, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { all, first, run, uuid } from "../db";
import { invalid, notFound } from "../errors";
import { EMAIL_RE } from "../auth/email";
import { assertDailyLimit } from "../safety/limits";
import { utcDay } from "../usage";
import { LEGAL_VERSION } from "@/legal/docs";
import { resetSafetyCache, SAFETY_LANGS, type SafetyLang } from "../safety/filter";

// ───────── รายการคำ / โดเมน ─────────
export async function safetyLists(ctx: Ctx) {
  await requireAppAdmin(ctx);
  const [words, domains] = await Promise.all([
    all<{ word: string; lang: string }>(ctx.db, "SELECT word, lang FROM safety_words ORDER BY lang, word"),
    all<{ domain: string; reason: string | null }>(ctx.db, "SELECT domain, reason FROM blocked_domains ORDER BY domain"),
  ]);
  return { words, domains };
}

export async function addWord(ctx: Ctx, word: string, lang: SafetyLang) {
  const uid = await requireAppAdmin(ctx);
  const w = word.trim().toLowerCase();
  if (w.length < 2 || w.length > 40 || !SAFETY_LANGS.includes(lang)) throw invalid("invalid_word");
  await run(ctx.db, "INSERT INTO safety_words (word, lang, added_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", w, lang, uid, ctx.now());
  resetSafetyCache();
}
export async function removeWord(ctx: Ctx, word: string) {
  await requireAppAdmin(ctx);
  await run(ctx.db, "DELETE FROM safety_words WHERE word = ?", word);
  resetSafetyCache();
}
export async function addDomain(ctx: Ctx, domain: string, reason?: string | null) {
  const uid = await requireAppAdmin(ctx);
  const d = domain.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d)) throw invalid("invalid_domain");
  await run(ctx.db, "INSERT INTO blocked_domains (domain, reason, added_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", d, reason ?? null, uid, ctx.now());
  resetSafetyCache();
}
export async function removeDomain(ctx: Ctx, domain: string) {
  await requireAppAdmin(ctx);
  await run(ctx.db, "DELETE FROM blocked_domains WHERE domain = ?", domain);
  resetSafetyCache();
}

// ───────── เบต้าปิด ─────────
export async function createBetaCode(ctx: Ctx, opts: { max_uses?: number; expires_in_days?: number | null; note?: string | null }) {
  const uid = await requireAppAdmin(ctx);
  const max = Math.min(Math.max(Math.round(opts.max_uses ?? 1), 1), 1000);
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  const code = `BETA-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  await run(
    ctx.db,
    "INSERT INTO beta_codes (code, max_uses, expires_at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    code,
    max,
    opts.expires_in_days ? ctx.now() + opts.expires_in_days * 24 * 3600_000 : null,
    opts.note ? String(opts.note).slice(0, 100) : null,
    uid,
    ctx.now(),
  );
  return code;
}
export async function listBetaCodes(ctx: Ctx) {
  await requireAppAdmin(ctx);
  return all(ctx.db, "SELECT code, max_uses, uses, expires_at, note, created_at FROM beta_codes ORDER BY created_at DESC LIMIT 100");
}

export async function joinWaitlist(ctx: Ctx, input: { email: string; zone?: string; consent: boolean }) {
  if (!isBeta(ctx.env)) throw notFound("waitlist_closed"); // เปิดให้ทุกคนสมัครแล้ว ไม่เก็บอีเมลรอคิวเพิ่ม
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw invalid("invalid_email");
  if (input.consent !== true) throw invalid("consent_required");
  await run(
    ctx.db,
    "INSERT INTO waitlist (email, zone, consent_version, consent_at, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING",
    email,
    input.zone ?? "th",
    LEGAL_VERSION,
    ctx.now(),
    ctx.now(),
  );
}
export async function waitlistSummary(ctx: Ctx) {
  await requireAppAdmin(ctx);
  const [n, recent] = await Promise.all([
    first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM waitlist"),
    all<{ email: string; zone: string; created_at: number }>(ctx.db, "SELECT email, zone, created_at FROM waitlist ORDER BY created_at DESC LIMIT 50"),
  ]);
  return { total: n?.n ?? 0, recent };
}

// ───────── แจ้งบั๊ก / ความเห็น ─────────
export async function submitFeedback(ctx: Ctx, input: { kind: "bug" | "feedback"; message: string; page?: string | null }, userAgent: string | null) {
  const uid = requireUser(ctx);
  await assertDailyLimit(ctx, uid, "feedback");
  const msg = String(input.message ?? "").trim();
  if (msg.length < 3 || msg.length > 2000) throw invalid("invalid_message");
  const id = uuid();
  await run(
    ctx.db,
    "INSERT INTO feedback (id, user_id, kind, message, page, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id,
    uid,
    input.kind === "bug" ? "bug" : "feedback",
    msg,
    input.page ? String(input.page).slice(0, 200) : null,
    userAgent ? userAgent.slice(0, 300) : null,
    ctx.now(),
  );
  return id;
}
export async function feedbackQueue(ctx: Ctx) {
  await requireAppAdmin(ctx);
  return all(
    ctx.db,
    `SELECT f.id, f.kind, f.message, f.page, f.user_agent, f.status, f.created_at, coalesce(p.display_name, p.username) AS author
     FROM feedback f LEFT JOIN profiles p ON p.id = f.user_id WHERE f.status = 'open' ORDER BY f.created_at DESC LIMIT 100`,
  );
}
export async function closeFeedback(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  await run(ctx.db, "UPDATE feedback SET status = 'done' WHERE id = ?", id);
}

// ───────── สรุป error ฝั่ง server (Workers Logs ฟรีเก็บ 3 วัน → เก็บสรุปใน D1 เอง) ─────────
export async function recordServerError(env: Env, key: string, message: string, now = Date.now()) {
  try {
    await env.DB.prepare(
      `INSERT INTO error_daily (day, key, count, last_message, last_at) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT (day, key) DO UPDATE SET count = count + 1, last_message = excluded.last_message, last_at = excluded.last_at`,
    )
      .bind(utcDay(now), key.slice(0, 160), message.slice(0, 300), now)
      .run();
  } catch {
    // บันทึก error ไม่ได้ก็ปล่อย (ห้ามทำให้คำขอพังเพิ่ม)
  }
}
/**
 * #esport-voice-play-bug: รหัสข้อผิดพลาดจากเครื่องผู้ใช้ (เล่นเสียงไม่ได้ ฯลฯ) → error_daily เดียวกับฝั่งเซิร์ฟเวอร์ (หน้าแอดมินเห็น)
 * เก็บเฉพาะ รหัส · ชนิดไฟล์ · กลุ่มเครื่อง (android/ios/desktop) — ไม่เก็บ UA เต็ม/IP/ผู้ใช้/เนื้อเสียง
 */
export const CLIENT_ERROR_CODES = ["load_expired", "load_http", "load_offline", "media_format", "media_decode", "media_network", "play_blocked", "play_failed"] as const;
export function deviceGroup(ua: string | null): "android" | "ios" | "desktop" | "other" {
  if (!ua) return "other";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//i.test(ua))) return "ios";
  return /Windows|Macintosh|Linux|CrOS/i.test(ua) ? "desktop" : "other";
}
export async function recordClientError(ctx: Ctx, input: { code?: unknown; ext?: unknown }, ua: string | null): Promise<void> {
  requireUser(ctx);
  const code = String(input.code ?? "");
  const ext = String(input.ext ?? "");
  if (!(CLIENT_ERROR_CODES as readonly string[]).includes(code)) throw invalid("invalid_input");
  if (!["", "webm", "ogg", "m4a"].includes(ext)) throw invalid("invalid_input");
  await recordServerError(ctx.env, `client:voice:${code}:${ext || "-"}:${deviceGroup(ua)}`, "", ctx.now());
}
export async function errorSummary(ctx: Ctx) {
  await requireAppAdmin(ctx);
  return all(ctx.db, "SELECT day, key, count, last_message, last_at FROM error_daily WHERE day >= ? ORDER BY day DESC, count DESC LIMIT 100", utcDay(ctx.now() - 13 * 24 * 3600_000));
}

export const isBeta = (env: Pick<Env, "BETA_MODE">) => env.BETA_MODE === "1";
