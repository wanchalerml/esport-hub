/**
 * #report-problem (Kelvin 13:26): ปุ่ม "แจ้งปัญหา" ในตั้งค่า
 * - ข้อความ (3–2000 ตัว) + รูปหน้าจอที่ผู้ใช้เลือกเอง ≤ 3 รูป (PNG/JPEG/WebP ตรวจจากเนื้อไฟล์ · ≤ 400 KB/รูป หลังย่อในเครื่อง)
 * - แนบอัตโนมัติ: เวอร์ชันแอป · เบราว์เซอร์/OS (ตระกูล+รุ่นหลัก ไม่เก็บ UA เต็ม) · error ล่าสุด 5 ตัวของผู้แจ้ง (จาก client_errors · ไม่มีเนื้อหา)
 * - รูป: R2 private `REPORTS` (bucket แยกเฉพาะรูปแจ้งปัญหา · #91-r2 Kelvin 15:42) ถ้ามี · ไม่มี binding = เก็บใน D1 (รวมไม่เกิน 50 MB)
 *   ไม่เปิด public bucket · เสิร์ฟผ่าน Worker เฉพาะแอดมิน · ลบ 30 วัน (lifecycle ของ bucket + cron สำรอง)
 * - เพดานต่อคนต่อวัน: รูป ≤ 6 รูป และ ≤ 1.5 MB (นอกจากเพดานแจ้ง 10 ครั้ง/วัน)
 * - ใช้เพดานแจ้งต่อวันเดิมของ feedback (10/วัน/คน)
 */
import { requireAppAdmin, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, invalid, notFound } from "../errors";
import { assertDailyLimit } from "../safety/limits";
import { browserOf, osOf, sanitizePage, userHash } from "./client-errors";

export const REPORT_MAX_IMAGES = 3;
export const REPORT_MAX_IMAGE_BYTES = 400_000;
export const REPORT_D1_QUOTA_BYTES = 50 * 1024 * 1024;
export const REPORT_KEEP_DAYS = 30;
export const REPORT_DAILY_IMAGES = 6;
export const REPORT_DAILY_BYTES = 1_500_000;
const DAY = 24 * 3600_000;

/** ชนิดรูปจากเนื้อไฟล์ (ไม่เชื่อชื่อ/MIME ที่ส่งมา) */
export function sniffImage(b: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export interface RecentError {
  area: string;
  code: string;
  at: number;
  page: string | null;
  mime: string | null;
}
export async function recentErrorsOf(ctx: Ctx, uid: string, limit = 5): Promise<RecentError[]> {
  return all<RecentError>(ctx.db, "SELECT area, code, at, page, mime FROM client_errors WHERE user_hash = ? AND at > ? ORDER BY at DESC LIMIT ?", await userHash(uid), ctx.now() - 7 * DAY, limit);
}

export interface ReportInput {
  message: string;
  page?: string | null;
  app_version?: string | null;
  images: Uint8Array[];
}
export async function submitReport(ctx: Ctx, input: ReportInput, ua: string | null): Promise<{ id: string; images: number }> {
  const uid = requireUser(ctx);
  const msg = String(input.message ?? "").trim();
  if (msg.length < 3 || msg.length > 2000) throw invalid("invalid_message");
  if (input.images.length > REPORT_MAX_IMAGES) throw invalid("too_many_images");
  const imgs = input.images.map((b) => {
    if (b.byteLength === 0 || b.byteLength > REPORT_MAX_IMAGE_BYTES) throw new AppError("file_too_large", 413);
    const mime = sniffImage(b);
    if (!mime) throw new AppError("unsupported_type", 415);
    return { b, mime };
  });
  const bucket = ctx.env.REPORTS;
  const useR2 = !!bucket;
  if (imgs.length) {
    const today = await first<{ c: number; b: number }>(
      ctx.db,
      "SELECT count(*) AS c, coalesce(sum(i.size), 0) AS b FROM feedback_images i JOIN feedback f ON f.id = i.feedback_id WHERE f.user_id = ? AND i.created_at > ?",
      uid,
      ctx.now() - DAY,
    );
    const add = imgs.reduce((s, x) => s + x.b.byteLength, 0);
    if ((today?.c ?? 0) + imgs.length > REPORT_DAILY_IMAGES || (today?.b ?? 0) + add > REPORT_DAILY_BYTES) throw new AppError("image_daily_limit", 429);
  }
  if (!useR2 && imgs.length) {
    const used = await first<{ n: number }>(ctx.db, "SELECT coalesce(sum(size), 0) AS n FROM feedback_images WHERE data IS NOT NULL");
    if ((used?.n ?? 0) + imgs.reduce((s, x) => s + x.b.byteLength, 0) > REPORT_D1_QUOTA_BYTES) throw new AppError("storage_full", 507);
  }
  await assertDailyLimit(ctx, uid, "feedback");
  const id = uuid();
  const now = ctx.now();
  const version = typeof input.app_version === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(input.app_version) ? input.app_version : null;
  const recent = await recentErrorsOf(ctx, uid);
  await run(
    ctx.db,
    "INSERT INTO feedback (id, user_id, kind, message, page, user_agent, created_at, app_version, browser, os, recent_errors) VALUES (?, ?, 'bug', ?, ?, NULL, ?, ?, ?, ?, ?)",
    id,
    uid,
    msg,
    sanitizePage(input.page),
    now,
    version,
    browserOf(ua),
    osOf(ua),
    JSON.stringify(recent),
  );
  let n = 0;
  for (const { b, mime } of imgs) {
    n++;
    const key = `report/${id}/${n}`;
    if (bucket) await bucket.put(key, b, { httpMetadata: { contentType: mime } });
    await run(ctx.db, "INSERT INTO feedback_images (feedback_id, n, mime, size, r2_key, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, n, mime, b.byteLength, useR2 ? key : null, useR2 ? null : b, now);
  }
  return { id, images: n };
}

/** แอดมินเท่านั้น: รูปหน้าจอ 1 รูป */
export async function reportImage(ctx: Ctx, feedbackId: string, n: number): Promise<{ mime: string; body: ArrayBuffer | ReadableStream }> {
  await requireAppAdmin(ctx);
  const r = await first<{ mime: string; r2_key: string | null; data: ArrayBuffer | number[] | null }>(ctx.db, "SELECT mime, r2_key, data FROM feedback_images WHERE feedback_id = ? AND n = ?", feedbackId, n);
  if (!r) throw notFound();
  if (r.r2_key) {
    const o = await ctx.env.REPORTS?.get(r.r2_key);
    if (!o) throw notFound();
    return { mime: r.mime, body: o.body };
  }
  if (!r.data) throw notFound();
  // D1 คืน BLOB เป็น ArrayBuffer หรือ number[] แล้วแต่รันไทม์ → แปลงเป็นไบต์เสมอ
  const bytes = r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data as ArrayLike<number>);
  return { mime: r.mime, body: bytes.buffer as ArrayBuffer };
}

/** cron: ลบรูปเกิน 30 วัน (R2 + D1) · สำรองให้ lifecycle ของ bucket */
export async function cleanupReportImages(ctx: Ctx): Promise<number> {
  const cut = ctx.now() - REPORT_KEEP_DAYS * DAY;
  const old = await all<{ r2_key: string | null }>(ctx.db, "SELECT r2_key FROM feedback_images WHERE created_at < ? LIMIT 300", cut);
  const keys = old.map((o) => o.r2_key).filter((k): k is string => !!k);
  if (keys.length && ctx.env.REPORTS) await ctx.env.REPORTS.delete(keys);
  await run(ctx.db, "DELETE FROM feedback_images WHERE created_at < ?", cut);
  return old.length;
}

/**
 * #play-account-pages 1ก (Kelvin 15 ธ.ค. 20:12): ลบบัญชี = ลบเรื่องแจ้งปัญหาของผู้ใช้ทั้งแถว
 * feedback ของผู้ใช้ + feedback_followups (ของผู้ใช้ และที่อยู่ใต้เรื่องของผู้ใช้) + รูปแนบทั้ง D1 และ R2 `REPORTS`
 * เรื่องของผู้ใช้ที่เป็นหัวกลุ่ม (#report-dedupe) → ยกเรื่องที่เก่าสุดของคนอื่นในกลุ่มขึ้นเป็นหัวแทน (กลุ่มไม่แตก)
 */
export async function deleteUserFeedback(ctx: Ctx, userId: string): Promise<{ feedback: number; followups: number; images: number }> {
  const fb = (await all<{ id: string }>(ctx.db, "SELECT id FROM feedback WHERE user_id = ?", userId)).map((r) => r.id);
  const fu = (
    await all<{ id: string }>(
      ctx.db,
      "SELECT id FROM feedback_followups WHERE user_id = ?1 OR feedback_id IN (SELECT id FROM feedback WHERE user_id = ?1)",
      userId,
    )
  ).map((r) => r.id);
  // ยกหัวกลุ่มใหม่ก่อนลบ
  for (const head of fb) {
    const next = await first<{ id: string }>(ctx.db, "SELECT id FROM feedback WHERE group_id = ? AND coalesce(user_id, '') <> ? ORDER BY created_at, id LIMIT 1", head, userId);
    if (!next) continue;
    await ctx.db.batch([
      ctx.db.prepare("UPDATE feedback SET group_id = NULL WHERE id = ?").bind(next.id),
      ctx.db.prepare("UPDATE feedback SET group_id = ? WHERE group_id = ? AND id <> ?").bind(next.id, head, next.id),
    ]);
  }
  const keys: string[] = [];
  for (let i = 0; i < fb.length; i += 50) {
    const part = fb.slice(i, i + 50);
    const rows = await all<{ r2_key: string | null }>(ctx.db, `SELECT r2_key FROM feedback_images WHERE feedback_id IN (${part.map(() => "?").join(",")})`, ...part);
    keys.push(...rows.map((r) => r.r2_key).filter((k): k is string => !!k));
  }
  for (let i = 0; i < fu.length; i += 50) {
    const part = fu.slice(i, i + 50);
    const rows = await all<{ r2_key: string | null }>(ctx.db, `SELECT r2_key FROM feedback_followup_images WHERE followup_id IN (${part.map(() => "?").join(",")})`, ...part);
    keys.push(...rows.map((r) => r.r2_key).filter((k): k is string => !!k));
  }
  // R2 ก่อน D1: ถ้า R2 ล้ม แถวยังอยู่ให้ลองใหม่ได้ (ไม่ทิ้งไฟล์กำพร้า)
  for (let i = 0; i < keys.length; i += 1000) if (ctx.env.REPORTS) await ctx.env.REPORTS.delete(keys.slice(i, i + 1000));
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < fu.length; i += 50) {
    const part = fu.slice(i, i + 50);
    const qs = part.map(() => "?").join(",");
    stmts.push(ctx.db.prepare(`DELETE FROM feedback_followup_images WHERE followup_id IN (${qs})`).bind(...part));
    stmts.push(ctx.db.prepare(`DELETE FROM feedback_followups WHERE id IN (${qs})`).bind(...part));
  }
  for (let i = 0; i < fb.length; i += 50) {
    const part = fb.slice(i, i + 50);
    const qs = part.map(() => "?").join(",");
    stmts.push(ctx.db.prepare(`DELETE FROM feedback_images WHERE feedback_id IN (${qs})`).bind(...part));
    stmts.push(ctx.db.prepare(`DELETE FROM feedback WHERE id IN (${qs})`).bind(...part));
  }
  if (stmts.length) await ctx.db.batch(stmts);
  return { feedback: fb.length, followups: fu.length, images: keys.length };
}
