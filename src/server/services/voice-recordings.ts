/**
 * #arena-voice-r2-ok: ไฟล์อัดเสียงสำหรับวัดคุณภาพผู้ช่วย AI (ข้อยกเว้นเดียวของ "ห้าม R2" · Kelvin 14:42)
 * - เก็บใน R2 bucket แบบ private (binding VOICE_REC) · ไม่มี public/r2.dev · อ่าน/ลบผ่าน Worker ที่ตรวจสิทธิ์เท่านั้น
 * - อัดได้เฉพาะคนที่แอดมินเชิญและยอมรับแล้ว · ผู้ใหญ่เท่านั้น (ผู้เยาว์ตามกติกาโทร: <18 / ไทย <20 = ไม่ได้)
 * - อายุเก็บ = retention_days ที่ตกลงตอนเชิญ (1–365 วัน) · ผู้อัดลบเองได้ทุกเมื่อ · ถอนการยินยอม = ลบทุกไฟล์ของตัวเอง
 * - key ใน R2 = rec/<uuid> (ไม่มี user id/ชื่อในชื่อไฟล์) · ไม่เก็บไฟล์เสียงของผู้ใช้ทั่วไป (ข้อความเสียงในแชทยังเป็นระบบเดิม)
 */
import { isAppAdmin, requireActive, requireAppAdmin } from "../authz";
import { isMinorForCalls } from "../calls/relay";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { audit } from "../safety/traffic";

const DAY = 86_400_000;
export const VOICE_REC_MAX_BYTES = 10 * 1024 * 1024;
/** เพดานรวมของ bucket (ต่ำกว่าโควตาฟรี R2 10 GB) · ตั้ง VOICE_REC_MAX_GB ได้ แต่ห้ามเกิน 9 */
export const voiceRecCapBytes = (ctx: Ctx) => Math.min(9, Math.max(0.1, Number(ctx.env.VOICE_REC_MAX_GB ?? "5") || 5)) * 1024 ** 3;
const MIMES = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav", "audio/aac"]);

const bucket = (ctx: Ctx): R2Bucket => {
  const b = ctx.env.VOICE_REC;
  if (!b) throw new AppError("voice_rec_disabled", 503);
  return b;
};

/** แอดมินเชิญผู้อัด + กำหนดอายุเก็บที่ตกลงกัน · เชิญซ้ำ = อัปเดตเงื่อนไข (ต้องยอมรับใหม่) */
export async function inviteRecorder(ctx: Ctx, input: { user_id?: string; retention_days?: number; consent_version?: string }) {
  const admin = await requireAppAdmin(ctx);
  const userId = String(input.user_id ?? "");
  const days = Math.floor(Number(input.retention_days));
  const version = String(input.consent_version ?? "").slice(0, 40);
  if (!userId || !(await first(ctx.db, "SELECT 1 AS x FROM users WHERE id = ?", userId))) throw notFound("user_not_found");
  if (!(days >= 1 && days <= 365)) throw invalid("invalid_retention");
  if (!version) throw invalid("consent_version_required");
  if (await isMinorForCalls(ctx.db, userId, ctx.now())) throw forbidden("minor_not_allowed");
  await run(
    ctx.db,
    `INSERT INTO voice_rec_invites (user_id, invited_by, retention_days, consent_version, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET invited_by = excluded.invited_by, retention_days = excluded.retention_days,
       consent_version = excluded.consent_version, created_at = excluded.created_at, accepted_at = NULL, revoked_at = NULL`,
    userId, admin, days, version, ctx.now(),
  );
  await audit(ctx, "voice_rec_invite", { user_id: userId, retention_days: days, consent_version: version });
  return { ok: true };
}

type Invite = { retention_days: number; consent_version: string; accepted_at: number | null; revoked_at: number | null };
const inviteOf = (ctx: Ctx, uid: string) => first<Invite>(ctx.db, "SELECT retention_days, consent_version, accepted_at, revoked_at FROM voice_rec_invites WHERE user_id = ?", uid);

/** สถานะของผู้ใช้เอง (หน้าอัดใช้แสดงเงื่อนไขก่อนยอมรับ) */
export async function myRecorderStatus(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const inv = await inviteOf(ctx, uid);
  if (!inv || inv.revoked_at) return { invited: false as const };
  const n = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM voice_recordings WHERE user_id = ?", uid);
  return { invited: true as const, retention_days: inv.retention_days, consent_version: inv.consent_version, accepted: !!inv.accepted_at, recordings: n?.n ?? 0 };
}

/** ผู้อัดยอมรับเงื่อนไข (ต้องส่ง consent_version ตรงกับที่เชิญ = เห็นข้อความฉบับเดียวกัน) */
export async function acceptInvite(ctx: Ctx, consentVersion: string) {
  const uid = await requireActive(ctx);
  const inv = await inviteOf(ctx, uid);
  if (!inv || inv.revoked_at) throw forbidden("not_invited");
  if (inv.consent_version !== consentVersion) throw invalid("consent_version_mismatch");
  if (await isMinorForCalls(ctx.db, uid, ctx.now())) throw forbidden("minor_not_allowed");
  await run(ctx.db, "UPDATE voice_rec_invites SET accepted_at = ? WHERE user_id = ?", ctx.now(), uid);
  await audit(ctx, "voice_rec_accept", { consent_version: consentVersion });
  return { ok: true };
}

/** ถอนการยินยอม: ลบทุกไฟล์ของตัวเองทันที + ปิดสิทธิ์อัด */
export async function withdraw(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const deleted = await deleteWhere(ctx, "user_id = ?", uid);
  await run(ctx.db, "UPDATE voice_rec_invites SET revoked_at = ?, accepted_at = NULL WHERE user_id = ?", ctx.now(), uid);
  await audit(ctx, "voice_rec_withdraw", { deleted });
  return { ok: true, deleted };
}

/** อัปโหลด 1 ไฟล์ (body = ไฟล์เสียงดิบ) */
export async function saveRecording(ctx: Ctx, body: ArrayBuffer, mime: string, scriptId: string | null) {
  const uid = await requireActive(ctx);
  const b = bucket(ctx);
  const inv = await inviteOf(ctx, uid);
  if (!inv || inv.revoked_at || !inv.accepted_at) throw forbidden("not_invited");
  if (await isMinorForCalls(ctx.db, uid, ctx.now())) throw forbidden("minor_not_allowed");
  const type = mime.split(";")[0].trim().toLowerCase();
  if (!MIMES.has(type)) throw invalid("invalid_audio_type");
  if (body.byteLength === 0 || body.byteLength > VOICE_REC_MAX_BYTES) throw invalid("invalid_audio_size");
  const used = await first<{ n: number }>(ctx.db, "SELECT coalesce(sum(bytes), 0) AS n FROM voice_recordings");
  if ((used?.n ?? 0) + body.byteLength > voiceRecCapBytes(ctx)) throw new AppError("voice_rec_storage_full", 507);
  const id = uuid();
  const key = `rec/${id}`;
  const now = ctx.now();
  await b.put(key, body, { httpMetadata: { contentType: type } });
  await run(
    ctx.db,
    "INSERT INTO voice_recordings (id, user_id, r2_key, mime, bytes, script_id, consent_version, created_at, delete_after) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, uid, key, type, body.byteLength, scriptId ? scriptId.slice(0, 80) : null, inv.consent_version, now, now + inv.retention_days * DAY,
  );
  return { id, delete_after: now + inv.retention_days * DAY };
}

type Row = { id: string; user_id: string; r2_key: string; mime: string; bytes: number; script_id: string | null; created_at: number; delete_after: number };

/** รายการ: ของตัวเอง · แอดมิน (?all=1) เห็นทั้งหมดแต่ไม่มีข้อมูลส่วนตัวของผู้อัด (user id เท่านั้น) */
export async function listRecordings(ctx: Ctx, everyone = false) {
  const uid = await requireActive(ctx);
  if (everyone) await requireAppAdmin(ctx);
  const rows = everyone
    ? await all<Row>(ctx.db, "SELECT id, user_id, mime, bytes, script_id, created_at, delete_after FROM voice_recordings ORDER BY created_at DESC LIMIT 500")
    : await all<Row>(ctx.db, "SELECT id, user_id, mime, bytes, script_id, created_at, delete_after FROM voice_recordings WHERE user_id = ? ORDER BY created_at DESC LIMIT 500", uid);
  return rows.map(({ id, user_id, mime, bytes, script_id, created_at, delete_after }) => ({ id, ...(everyone ? { user_id } : {}), mime, bytes, script_id, created_at, delete_after }));
}

/** เจ้าของ หรือแอดมินแอป เท่านั้น */
async function ownedOrAdmin(ctx: Ctx, id: string): Promise<Row> {
  const uid = await requireActive(ctx);
  const r = await first<Row>(ctx.db, "SELECT * FROM voice_recordings WHERE id = ?", id);
  if (!r || (r.user_id !== uid && !(await isAppAdmin(ctx.db, uid)))) throw notFound();
  return r;
}

/** อ่านไฟล์ผ่าน Worker (no-store · ห้าม cache ที่ edge) */
export async function readRecording(ctx: Ctx, id: string): Promise<Response> {
  const r = await ownedOrAdmin(ctx, id);
  const obj = await bucket(ctx).get(r.r2_key);
  if (!obj) throw notFound();
  return new Response(obj.body, {
    headers: { "Content-Type": r.mime, "Content-Length": String(r.bytes), "Cache-Control": "private, no-store", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" },
  });
}

export async function deleteRecording(ctx: Ctx, id: string) {
  const r = await ownedOrAdmin(ctx, id);
  await deleteWhere(ctx, "id = ?", r.id);
  if (r.user_id !== ctx.userId) await audit(ctx, "voice_rec_delete", { id: r.id });
  return { ok: true };
}

/** ลบไฟล์ใน R2 ก่อนแถวใน D1 (ล้มกลางทาง = แถวยังอยู่ให้ลบซ้ำ ไม่มีไฟล์กำพร้า) · ครั้งละ 500 สูงสุด 10 รอบ */
async function deleteWhere(ctx: Ctx, where: string, ...params: unknown[]): Promise<number> {
  const b = ctx.env.VOICE_REC;
  if (!b) return 0;
  let total = 0;
  for (let i = 0; i < 10; i++) {
    const rows = await all<{ id: string; r2_key: string }>(ctx.db, `SELECT id, r2_key FROM voice_recordings WHERE ${where} LIMIT 500`, ...params);
    if (!rows.length) break;
    await b.delete(rows.map((r) => r.r2_key));
    await ctx.db.batch(rows.map((r) => ctx.db.prepare("DELETE FROM voice_recordings WHERE id = ?").bind(r.id)));
    total += rows.length;
    if (rows.length < 500) break;
  }
  return total;
}

/** ลบบัญชี (consent.deleteAccount): ลบไฟล์ใน R2 ก่อน — แถวจะหายตาม ON DELETE CASCADE แต่ไฟล์ไม่หายเอง */
export async function deleteUserRecordings(ctx: Ctx, userId: string): Promise<number> {
  return deleteWhere(ctx, "user_id = ?", userId);
}

/** cron รายชั่วโมง: ลบไฟล์ที่ครบอายุเก็บ (≤ 500 ไฟล์/รอบ) · ไม่มี binding = ข้าม (ไม่ลบแถวทิ้งโดยไฟล์ยังอยู่) */
export async function purgeExpiredRecordings(ctx: Ctx): Promise<number> {
  if (!ctx.env.VOICE_REC) return 0;
  return deleteWhere(ctx, "delete_after <= ?", ctx.now());
}
