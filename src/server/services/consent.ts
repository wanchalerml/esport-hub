/**
 * ความยินยอมผู้ปกครอง (#esport-age · Kelvin ตัดสิน 1 ธ.ค. 2569)
 * - โซนไทย อายุ 13–19 → ต้องยินยอมก่อนใช้งาน (flag PARENTAL_CONSENT_TH_UNDER20 เปิดเป็นค่าเริ่มต้น)
 * - ระหว่างรอ: ใช้ได้แค่หน้ารอยืนยัน · ไม่ยินยอมภายใน 14 วัน → ลบบัญชีและข้อมูล (cron)
 * - ผู้ปกครองถอนยินยอมจากลิงก์ในอีเมล → ระงับบัญชีทันที
 * - เก็บเวลา อีเมลผู้ปกครอง และเวอร์ชันข้อความยินยอมที่กด
 */
import { clearStars } from "./stars";
import { consentConfirmedEmail, parentRequestEmail } from "@/consent/emails";
import { clearSessionCache } from "../auth/session";
import { kickUser } from "../hub";
import { CURRENT_CONSENT_VERSION, currentConsent } from "@/consent/texts";
import { ageOn, requireUser } from "../authz";
import { EMAIL_RE, sendEmail } from "../auth/email";
import { randomToken, sha256 } from "../auth/crypto";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { AppError, invalid, notFound } from "../errors";
import { disconnectFromRooms } from "./rooms";
import { deleteUserPairs } from "./stt-pairs";
import { deleteUserFeedback } from "./report-problem";
import { rememberAuthorsOf, roomsEverOf } from "./room-history";

export const CONSENT_WINDOW_MS = 14 * 24 * 3600_000;
const MAX_SENDS = 5;
const RESEND_GAP_MS = 60_000;

/** flag เปิดเป็นค่าเริ่มต้น · ปิดได้ด้วย PARENTAL_CONSENT_TH_UNDER20="0" */
export function consentFlagOn(ctx: Pick<Ctx, "env">): boolean {
  return ctx.env.PARENTAL_CONSENT_TH_UNDER20 !== "0";
}

export function consentRequired(ctx: Pick<Ctx, "env">, zone: string | null, birthDate: string | null, now: number): boolean {
  if (!consentFlagOn(ctx) || zone !== "th" || !birthDate) return false;
  return ageOn(birthDate, now) < 20;
}

/** เริ่มนับ 14 วัน + ตั้งสถานะ required (เรียกตอน onboarding หรือย้ายเข้าโซนไทย) */
export async function startConsent(ctx: Ctx, userId: string) {
  const now = ctx.now();
  await ctx.db.batch([
    ctx.db
      .prepare("INSERT INTO parental_consents (user_id, deadline_at, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING")
      .bind(userId, now + CONSENT_WINDOW_MS, now),
    ctx.db.prepare("UPDATE profiles SET parental_consent = 'required' WHERE id = ? AND parental_consent = 'not_required'").bind(userId),
  ]);
}

interface ConsentRow {
  user_id: string;
  status: "pending" | "granted" | "withdrawn";
  parent_email: string | null;
  consent_version: string | null;
  consent_locale: string | null;
  deadline_at: number;
  requested_at: number | null;
  send_count: number;
  granted_at: number | null;
  withdrawn_at: number | null;
}

const maskEmail = (e: string) => e.replace(/^(.)[^@]*(@.*)$/, "$1***$2");

/** สถานะของตัวเอง (หน้ารอยืนยัน) */
export async function myConsentStatus(ctx: Ctx) {
  const uid = requireUser(ctx);
  const r = await first<ConsentRow>(ctx.db, "SELECT * FROM parental_consents WHERE user_id = ?", uid);
  if (!r) return null;
  return {
    status: r.status,
    parent_email: r.parent_email ? maskEmail(r.parent_email) : null,
    deadline_at: r.deadline_at,
    requested_at: r.requested_at,
    sends_left: Math.max(MAX_SENDS - r.send_count, 0),
  };
}

/** วัยรุ่นกรอกอีเมลผู้ปกครอง → ส่งลิงก์ยืนยัน (คืน link เฉพาะ DEV_EMAIL_ECHO=1) */
export async function requestParentConsent(
  ctx: Ctx,
  parentEmailRaw: string,
  origin: string,
): Promise<{ devLink?: string }> {
  const uid = requireUser(ctx);
  const now = ctx.now();
  const r = await first<ConsentRow>(ctx.db, "SELECT * FROM parental_consents WHERE user_id = ?", uid);
  if (!r || r.status !== "pending") throw invalid("consent_not_pending");
  if (r.deadline_at <= now) throw invalid("consent_expired");
  const parentEmail = parentEmailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(parentEmail)) throw invalid("invalid_email");
  const me = await first<{ email: string | null; username: string | null; display_name: string | null }>(
    ctx.db,
    "SELECT u.email, p.username, p.display_name FROM users u JOIN profiles p ON p.id = u.id WHERE u.id = ?",
    uid,
  );
  if (me?.email && me.email.toLowerCase() === parentEmail) throw invalid("parent_email_same_as_child");
  if (r.send_count >= MAX_SENDS) throw new AppError("rate_limited", 429);
  if (r.requested_at && now - r.requested_at < RESEND_GAP_MS) throw new AppError("rate_limited", 429);

  const token = randomToken();
  await run(
    ctx.db,
    `UPDATE parental_consents SET parent_email = ?, request_token_hash = ?, requested_at = ?, send_count = send_count + 1
     WHERE user_id = ? AND status = 'pending'`,
    parentEmail,
    await sha256(token),
    now,
    uid,
  );
  const link = `${origin}/chat/consent/parent?token=${encodeURIComponent(token)}`;
  if (ctx.env.DEV_EMAIL_ECHO === "1") return { devLink: link };
  const who = me?.display_name ?? me?.username ?? "";
  const deadline = new Date(r.deadline_at).toISOString().slice(0, 10);
  const mail = parentRequestEmail({ who, version: CURRENT_CONSENT_VERSION, link, deadline });
  await sendEmail(ctx, parentEmail, mail.subject, mail.text);
  return {};
}

/** ข้อมูลสำหรับหน้าผู้ปกครอง (ไม่ต้องล็อกอิน · ใช้ token) */
export async function getParentRequest(ctx: Ctx, token: string) {
  const r = await first<ConsentRow & { username: string | null; display_name: string | null }>(
    ctx.db,
    `SELECT c.*, p.username, p.display_name FROM parental_consents c JOIN profiles p ON p.id = c.user_id
     WHERE c.request_token_hash = ? AND c.status = 'pending' AND c.deadline_at > ?`,
    await sha256(token),
    ctx.now(),
  );
  if (!r) throw notFound("consent_link_invalid");
  return { child: r.display_name ?? r.username, username: r.username, deadline_at: r.deadline_at, consent: currentConsent() };
}

/**
 * ผู้ปกครองกดยินยอม/ไม่ยินยอม
 * - ยินยอม: ต้องตรงเวอร์ชันข้อความปัจจุบัน → granted + ส่งอีเมลยืนยันพร้อมลิงก์ถอนยินยอม
 * - ไม่ยินยอม: ลบบัญชีและข้อมูลทันที
 */
export async function decideParentConsent(
  ctx: Ctx,
  token: string,
  decision: "grant" | "deny",
  version: string,
  locale: "th" | "en",
  origin: string,
): Promise<{ status: "granted" | "deleted"; devWithdrawLink?: string }> {
  const now = ctx.now();
  const hash = await sha256(token);
  if (decision === "grant") {
    if (version !== CURRENT_CONSENT_VERSION) throw invalid("consent_version_changed");
    const withdrawToken = randomToken();
    const r = await first<{ user_id: string; parent_email: string }>(
      ctx.db,
      `UPDATE parental_consents
         SET status = 'granted', granted_at = ?1, consent_version = ?2, consent_locale = ?3,
             request_token_hash = NULL, withdraw_token_hash = ?4
       WHERE request_token_hash = ?5 AND status = 'pending' AND deadline_at > ?1
       RETURNING user_id, parent_email`,
      now,
      version,
      locale === "en" ? "en" : "th",
      await sha256(withdrawToken),
      hash,
    );
    if (!r) throw notFound("consent_link_invalid");
    await run(ctx.db, "UPDATE profiles SET parental_consent = 'granted', updated_at = ? WHERE id = ?", now, r.user_id);
    const link = `${origin}/chat/consent/withdraw?token=${encodeURIComponent(withdrawToken)}`;
    if (ctx.env.DEV_EMAIL_ECHO === "1") return { status: "granted", devWithdrawLink: link };
    const mail = consentConfirmedEmail({ version, at: new Date(now).toISOString(), link });
    await sendEmail(ctx, r.parent_email, mail.subject, mail.text);
    return { status: "granted" };
  }
  const r = await first<{ user_id: string }>(
    ctx.db,
    `UPDATE parental_consents SET request_token_hash = NULL
     WHERE request_token_hash = ? AND status = 'pending' RETURNING user_id`,
    hash,
  );
  if (!r) throw notFound("consent_link_invalid");
  await deleteAccount(ctx, r.user_id);
  return { status: "deleted" };
}

export async function getWithdrawInfo(ctx: Ctx, token: string) {
  const r = await first<ConsentRow & { username: string | null }>(
    ctx.db,
    `SELECT c.*, p.username FROM parental_consents c JOIN profiles p ON p.id = c.user_id WHERE c.withdraw_token_hash = ?`,
    await sha256(token),
  );
  if (!r) throw notFound("consent_link_invalid");
  return { username: r.username, status: r.status, granted_at: r.granted_at, withdrawn_at: r.withdrawn_at };
}

/** ผู้ปกครองถอนยินยอม → ระงับบัญชีทันที (ลบ session + ตัด WebSocket ทุกห้อง) */
export async function withdrawConsent(ctx: Ctx, token: string): Promise<void> {
  const now = ctx.now();
  const hash = await sha256(token);
  const r = await first<{ user_id: string }>(
    ctx.db,
    `UPDATE parental_consents SET status = 'withdrawn', withdrawn_at = ?
     WHERE withdraw_token_hash = ? AND status = 'granted' RETURNING user_id`,
    now,
    hash,
  );
  if (!r) {
    // ถอนไปแล้ว = สำเร็จซ้ำได้ (idempotent) · token ผิด = not found
    const again = await first(ctx.db, "SELECT 1 AS x FROM parental_consents WHERE withdraw_token_hash = ? AND status = 'withdrawn'", hash);
    if (again) return;
    throw notFound("consent_link_invalid");
  }
  await ctx.db.batch([
    ctx.db.prepare("UPDATE profiles SET suspended_at = ?, updated_at = ? WHERE id = ?").bind(now, now, r.user_id),
    ctx.db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(r.user_id),
  ]);
  await kickUser(ctx.env, r.user_id, "suspended"); // ตัด WebSocket ทุกแท็บทันที (#esport-realtime)
  clearSessionCache(); // cache session ใน isolate นี้หมดอายุทันที (isolate อื่น ≤ 10 วิ · บัญชีถูกระงับแล้วจึงใช้งานไม่ได้อยู่ดี)
  await disconnectFromRooms(ctx, await roomsOf(ctx, r.user_id), r.user_id);
}

/** ห้องทั้งหมดที่ผู้ใช้อยู่ (internal) */
async function roomsOf(ctx: Ctx, userId: string): Promise<string[]> {
  const rows = await all<{ room: string }>(
    ctx.db,
    `SELECT 'channel:' || c.id AS room FROM channels c JOIN members m ON m.server_id = c.server_id WHERE m.user_id = ?1
     UNION ALL SELECT 'dm:' || thread_id FROM dm_members WHERE user_id = ?1`,
    userId,
  );
  return rows.map((r) => r.room);
}

/** ลบบัญชีและข้อมูลทั้งหมด: ข้อความใน DO, เซิร์ฟเวอร์ที่เป็นเจ้าของ, แถวทั้งหมดใน D1 (ON DELETE CASCADE) */
export async function deleteAccount(ctx: Ctx, userId: string): Promise<void> {
  const rooms = await roomsEverOf(ctx, userId);
  const ns = ctx.env.CHAT_ROOM;
  await Promise.all(
    rooms.map(async (room) => {
      try {
        await ns.get(ns.idFromName(room)).purgeAuthor(userId);
      } catch {
        // ห้องไม่เคยเปิด
      }
    }),
  );
  // เซิร์ฟเวอร์ที่เป็นเจ้าของจะถูกลบ → จำผู้เขียนคนอื่นไว้ก่อน (ยังดาวน์โหลด/ลบข้อความตัวเองได้)
  const owned = await all<{ room: string }>(
    ctx.db,
    "SELECT 'channel:' || c.id AS room FROM channels c JOIN servers s ON s.id = c.server_id WHERE s.owner_id = ?",
    userId,
  );
  await rememberAuthorsOf(ctx, owned.map((r) => r.room));
  await clearStars(ctx, userId); // #msg-pin-star
  await deleteUserPairs(ctx, userId); // คู่เสียง/คำถอดใน R2 (#stt-correct)
  await deleteUserFeedback(ctx, userId); // เรื่องแจ้งปัญหา + ติดตาม + รูป (D1/R2 REPORTS) · Kelvin 1ก 15 ธ.ค.
  const email = await first<{ email: string | null }>(ctx.db, "SELECT email FROM users WHERE id = ?", userId);
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM servers WHERE owner_id = ?").bind(userId),
    ctx.db.prepare("DELETE FROM media_tokens WHERE author_id = ?").bind(userId),
    ctx.db.prepare("DELETE FROM email_tokens WHERE email = ?").bind(email?.email ?? ""),
    ctx.db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
}

/** cron รายวัน: ลบบัญชีที่ไม่ได้รับความยินยอมภายใน 14 วัน */
export async function purgeExpiredConsents(ctx: Ctx): Promise<number> {
  const rows = await all<{ user_id: string }>(
    ctx.db,
    "SELECT user_id FROM parental_consents WHERE status = 'pending' AND deadline_at <= ? LIMIT 200",
    ctx.now(),
  );
  for (const r of rows) await deleteAccount(ctx, r.user_id);
  return rows.length;
}
