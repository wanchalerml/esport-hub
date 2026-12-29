/**
 * #stt-correct (superapp-94): คู่ เสียง + คำถอดเดิม + คำที่เจ้าของเสียงแก้ — เก็บเฉพาะคนที่ยินยอมแยก (ค่าเริ่ม = ไม่เก็บ)
 * - สวิตช์: STT_PAIRS_ENABLED=1 และมี R2 private (VOICE_REC) · prod ปิดไว้จน Kelvin อนุมัติข้อความยินยอม (src/consent/stt-pairs.ts)
 * - ผู้เยาว์/ไม่ทราบอายุ (กติกาเดียวกับสาย: <18 · ไทย <20 · ไม่มีวันเกิด) = ไม่เก็บ ไม่ถามยินยอม
 * - ถอน = ลบคู่ทั้งหมดของคนนั้น (R2 ก่อน D1) · ลบบัญชี = ลบด้วย · ครบอายุ = cron ลบ
 * - ใช้ 2 ทาง: คู่ที่แอดมินตรวจแล้ว → ส่งออกเป็นชุดทดสอบ eval/stt · คำที่ถูกแก้ในคู่ที่ตรวจแล้ว → stt_vocab (คำศัพท์ช่วยถอดเสียงต่อภาษา)
 * - key ใน R2 = stt/<uuid> (ไม่มี user id/ห้องในชื่อไฟล์) · อ่านไฟล์ผ่าน Worker ที่ตรวจสิทธิ์แอดมินเท่านั้น
 */
import { requireActive, requireAppAdmin } from "../authz";
import { sha256 } from "../auth/crypto";
import { isMinorForCalls } from "../calls/relay";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { audit } from "../safety/traffic";
import { sttPairConsentOk, STT_PAIR_CONSENT_VERSION, STT_PAIR_RETENTION_DAYS } from "@/consent/stt-pairs";

const DAY = 86_400_000;
export const STT_PAIR_MAX_BYTES = 10 * 1024 * 1024;
/** เพดานรวมไฟล์ของคู่คำ (ต่ำกว่าโควตาฟรี R2 มาก · แชร์ bucket กับไฟล์อัด AI) */
export const sttPairsCapBytes = (ctx: Ctx) => Math.min(2, Math.max(0.1, Number(ctx.env.STT_PAIRS_MAX_GB ?? "1") || 1)) * 1024 ** 3;
/** คำศัพท์ต่อภาษาที่ส่งเป็น initial_prompt (สั้น ๆ พอ · ต้องถูกแก้ ≥ 2 ครั้งจากคู่ที่ตรวจแล้ว) */
export const VOCAB_PROMPT_WORDS = 30;
export const VOCAB_MIN_N = 2;

export const pairsEnabled = (ctx: Ctx) => ctx.env.STT_PAIRS_ENABLED === "1" && !!ctx.env.VOICE_REC;

type Consent = { consent_version: string; consented_at: number };
const consentOf = (ctx: Ctx, uid: string) => first<Consent>(ctx.db, "SELECT consent_version, consented_at FROM stt_pair_consent WHERE user_id = ?", uid);

/** สถานะของผู้ใช้เอง: available = ถามยินยอมได้ · consented = ยินยอมฉบับปัจจุบันแล้ว · หน้าตั้งค่าแสดงปุ่มถอนเมื่อมีคู่/ยินยอมอยู่เสมอ */
export async function myPairStatus(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const minor = await isMinorForCalls(ctx.db, uid, ctx.now());
  const c = await consentOf(ctx, uid);
  const n = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM stt_pairs WHERE user_id = ?", uid);
  return {
    enabled: pairsEnabled(ctx),
    minor,
    available: pairsEnabled(ctx) && !minor,
    consented: sttPairConsentOk(c?.consent_version),
    consent_version: STT_PAIR_CONSENT_VERSION,
    pairs: n?.n ?? 0,
  };
}

/** ยินยอม (ต้องส่ง version ตรงกับข้อความที่เห็น) หรือถอน (ลบคู่ทั้งหมดทันที · ทำได้เสมอแม้สวิตช์ปิด) */
export async function setPairConsent(ctx: Ctx, input: { on?: boolean; consent_version?: string }) {
  const uid = await requireActive(ctx);
  if (input.on !== true) {
    const deleted = await deleteWhere(ctx, "user_id = ?", uid);
    if (ctx.env.VOICE_REC) await deleteDrafts(ctx, "user_id = ?", uid); // #lao-record-verify: ร่างที่ยังไม่ยืนยันด้วย
    await run(ctx.db, "DELETE FROM stt_pair_consent WHERE user_id = ?", uid);
    await audit(ctx, "stt_pair_withdraw", { deleted });
    return { ok: true, deleted };
  }
  if (!pairsEnabled(ctx)) throw new AppError("stt_pairs_disabled", 503);
  if (String(input.consent_version ?? "") !== STT_PAIR_CONSENT_VERSION) throw invalid("consent_version_mismatch");
  if (await isMinorForCalls(ctx.db, uid, ctx.now())) throw forbidden("minor_not_allowed");
  await run(
    ctx.db,
    `INSERT INTO stt_pair_consent (user_id, consent_version, consented_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET consent_version = excluded.consent_version, consented_at = excluded.consented_at`,
    uid, STT_PAIR_CONSENT_VERSION, ctx.now(),
  );
  await audit(ctx, "stt_pair_consent", { consent_version: STT_PAIR_CONSENT_VERSION });
  return { ok: true };
}

/** ต้องถามยินยอมไหม (หลังแก้คำ): เปิดอยู่ + ผู้ใหญ่ + ยังไม่ยินยอมฉบับปัจจุบัน */
export async function shouldAsk(ctx: Ctx, uid: string): Promise<boolean> {
  if (!pairsEnabled(ctx)) return false;
  const c = await consentOf(ctx, uid);
  if (sttPairConsentOk(c?.consent_version)) return false;
  return !(await isMinorForCalls(ctx.db, uid, ctx.now()));
}

/** ผู้ใช้ยินยอมแล้ว + ผู้ใหญ่ + สวิตช์เปิด = เก็บได้ (เรียกก่อนดึงไฟล์เสียงจาก DO เพื่อไม่ย้ายไฟล์โดยไม่จำเป็น) */
export async function canStore(ctx: Ctx, uid: string): Promise<boolean> {
  if (!pairsEnabled(ctx)) return false;
  const c = await consentOf(ctx, uid);
  if (!sttPairConsentOk(c?.consent_version)) return false;
  return !(await isMinorForCalls(ctx.db, uid, ctx.now()));
}

const MIMES = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/wav"]);

/**
 * เก็บ/อัปเดตคู่ของข้อความเสียง 1 อัน (เรียกหลัง canStore = true เท่านั้น)
 * แก้ซ้ำ = อัปเดตคำที่แก้ + ภาษา/คำถอดที่ใช้จริง (อาจถอดใหม่เป็นภาษาอื่น · #stt-spoken-lang) + กลับไปรอตรวจ (ไม่อัปโหลดเสียงซ้ำ)
 */
export async function storePair(
  ctx: Ctx,
  uid: string,
  p: { srcKey: string; lang: string | null; orig: string; fixed: string; durMs: number; audio?: () => Promise<{ data: ArrayBuffer; mime: string } | null> },
): Promise<{ stored: boolean }> {
  if (!(await canStore(ctx, uid))) return { stored: false };
  const src = await sha256(p.srcKey);
  const now = ctx.now();
  const had = await first<{ id: string; user_id: string }>(ctx.db, "SELECT id, user_id FROM stt_pairs WHERE src_hash = ?", src);
  if (had) {
    if (had.user_id !== uid) return { stored: false };
    await run(ctx.db, "UPDATE stt_pairs SET lang = ?, orig = ?, fixed = ?, review = 'pending', reviewed_by = NULL, reviewed_at = NULL, updated_at = ? WHERE id = ?", p.lang, p.orig, p.fixed, now, had.id);
    return { stored: true };
  }
  const file = await p.audio?.();
  if (!file) return { stored: false };
  const type = file.mime.split(";")[0].trim().toLowerCase();
  if (!MIMES.has(type) || file.data.byteLength === 0 || file.data.byteLength > STT_PAIR_MAX_BYTES) return { stored: false };
  const used = await first<{ n: number }>(ctx.db, "SELECT coalesce(sum(bytes), 0) AS n FROM stt_pairs");
  if ((used?.n ?? 0) + file.data.byteLength > sttPairsCapBytes(ctx)) return { stored: false }; // เต็ม = ไม่เก็บเงียบ ๆ (แก้คำยังสำเร็จ)
  const id = uuid();
  const key = `stt/${id}`;
  await ctx.env.VOICE_REC!.put(key, file.data, { httpMetadata: { contentType: type } });
  await run(
    ctx.db,
    `INSERT INTO stt_pairs (id, user_id, src_hash, lang, r2_key, mime, bytes, dur_ms, orig, fixed, consent_version, created_at, updated_at, delete_after)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, uid, src, p.lang, key, type, file.data.byteLength, Math.max(0, Math.round(p.durMs)), p.orig, p.fixed, (await consentOf(ctx, uid))?.consent_version ?? STT_PAIR_CONSENT_VERSION, now, now, now + STT_PAIR_RETENTION_DAYS * DAY,
  );
  return { stored: true };
}

type PairRow = { id: string; lang: string | null; mime: string; bytes: number; dur_ms: number; orig: string; fixed: string; review: string; source: string; script_id: string | null; created_at: number; updated_at: number };
/** #lao-record-verify: คู่จากหน้าอัดที่ถูกสุ่มให้แอดมินตรวจ (เข้าชุดทดสอบแล้ว · ตรวจแล้วไม่ใช้ = rejected ออกจากชุด) */
const SPOT_WHERE = "source = 'lab' AND spot = 1 AND reviewed_at IS NULL AND review = 'approved'";

/** แอดมิน: รายการคู่ (ไม่แสดงตัวตนผู้อัด) · review = pending/approved/rejected/spot */
export async function listPairs(ctx: Ctx, review: string | null) {
  await requireAppAdmin(ctx);
  const r = review && ["pending", "approved", "rejected", "spot"].includes(review) ? review : "pending";
  const rows = await all<PairRow>(
    ctx.db,
    `SELECT id, lang, mime, bytes, dur_ms, orig, fixed, review, source, script_id, created_at, updated_at FROM stt_pairs WHERE ${r === "spot" ? SPOT_WHERE : "review = ?"} ORDER BY updated_at DESC LIMIT 200`,
    ...(r === "spot" ? [] : [r]),
  );
  const counts = await all<{ review: string; n: number }>(ctx.db, `SELECT review, count(*) AS n FROM stt_pairs GROUP BY review UNION ALL SELECT 'spot', count(*) FROM stt_pairs WHERE ${SPOT_WHERE}`);
  return { review: r, pairs: rows, counts: Object.fromEntries(counts.map((c) => [c.review, c.n])) as Record<string, number> };
}

/** คำในข้อความ (ตัดคำตามภาษา · ลาว/ไทยไม่มีช่องว่าง) */
export function words(text: string, lang: string | null): string[] {
  const t = text.normalize("NFC").toLowerCase();
  try {
    const seg = new Intl.Segmenter(lang || undefined, { granularity: "word" });
    return [...seg.segment(t)].filter((s) => s.isWordLike).map((s) => s.segment.trim()).filter(Boolean);
  } catch {
    return t.split(/[\s.,!?;:"'()]+/).filter(Boolean);
  }
}

/** คำที่ผู้ใช้เติม/เปลี่ยน (อยู่ในคำที่แก้แต่ไม่อยู่ในคำถอดเดิม) · ตัดตัวเลขล้วน/คำ 1 ตัวอักษร */
export function correctedWords(orig: string, fixed: string, lang: string | null): string[] {
  const before = new Set(words(orig, lang));
  return [...new Set(words(fixed, lang))].filter((w) => !before.has(w) && w.length > 1 && !/^\d+$/.test(w)).slice(0, 20);
}

/** แอดมินตรวจ: approved = เข้าชุดทดสอบ + คำที่แก้เข้าคำศัพท์ต่อภาษา · rejected = ไม่ใช้ */
export async function reviewPair(ctx: Ctx, id: string, verdict: string) {
  const admin = await requireAppAdmin(ctx);
  if (verdict !== "approved" && verdict !== "rejected") throw invalid("invalid_verdict");
  const p = await first<{ lang: string | null; orig: string; fixed: string; review: string }>(ctx.db, "SELECT lang, orig, fixed, review FROM stt_pairs WHERE id = ?", id);
  if (!p) throw notFound();
  const now = ctx.now();
  const stmts = [ctx.db.prepare("UPDATE stt_pairs SET review = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?").bind(verdict, admin, now, id)];
  if (verdict === "approved" && p.review !== "approved" && p.lang) {
    for (const w of correctedWords(p.orig, p.fixed, p.lang)) {
      stmts.push(
        ctx.db
          .prepare("INSERT INTO stt_vocab (lang, word, n, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT (lang, word) DO UPDATE SET n = n + 1, updated_at = excluded.updated_at")
          .bind(p.lang, w.slice(0, 40), now),
      );
    }
  }
  await ctx.db.batch(stmts);
  return { ok: true };
}

/** คำศัพท์ช่วยถอดเสียงของภาษา (คำที่ถูกแก้ ≥ 2 ครั้ง เรียงจากบ่อยสุด) · ใช้เป็น initial_prompt */
export async function vocabFor(db: D1Database, lang: string | null): Promise<string[]> {
  if (!lang) return [];
  const rows = await db
    .prepare("SELECT word FROM stt_vocab WHERE lang = ? AND n >= ? ORDER BY n DESC, updated_at DESC LIMIT ?")
    .bind(lang, VOCAB_MIN_N, VOCAB_PROMPT_WORDS)
    .all<{ word: string }>()
    .catch(() => null);
  return rows?.results.map((r) => r.word) ?? [];
}

/** แอดมิน: ส่งออกคู่ที่ตรวจแล้วเป็นชุดทดสอบ (eval/stt) · เสียงดึงผ่าน audio_path (ต้องล็อกอินแอดมิน) */
export async function exportApproved(ctx: Ctx, lang: string | null) {
  await requireAppAdmin(ctx);
  const rows = await all<{ id: string; lang: string | null; mime: string; dur_ms: number; orig: string; fixed: string; source: string; script_id: string | null }>(
    ctx.db,
    `SELECT id, lang, mime, dur_ms, orig, fixed, source, script_id FROM stt_pairs WHERE review = 'approved' ${lang ? "AND lang = ?" : ""} ORDER BY created_at LIMIT 2000`,
    ...(lang ? [lang] : []),
  );
  await audit(ctx, "stt_pair_export", { lang, rows: rows.length });
  return { version: 1, pairs: rows.map((r) => ({ ...r, reference: r.fixed, hypothesis: r.orig, audio_path: `/chat/api/admin/stt-pairs/${r.id}/audio` })) };
}

export async function readPairAudio(ctx: Ctx, id: string): Promise<Response> {
  await requireAppAdmin(ctx);
  const r = await first<{ r2_key: string; mime: string; bytes: number }>(ctx.db, "SELECT r2_key, mime, bytes FROM stt_pairs WHERE id = ?", id);
  const b = ctx.env.VOICE_REC;
  if (!r || !b) throw notFound();
  const obj = await b.get(r.r2_key);
  if (!obj) throw notFound();
  return new Response(obj.body, {
    headers: { "Content-Type": r.mime, "Content-Length": String(r.bytes), "Cache-Control": "private, no-store", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" },
  });
}

export async function deletePair(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  const n = await deleteWhere(ctx, "id = ?", id);
  if (!n) throw notFound();
  await audit(ctx, "stt_pair_delete", { id });
  return { ok: true };
}

/** ลบไฟล์ใน R2 ก่อนแถวใน D1 (ล้มกลางทาง = แถวยังอยู่ให้ลบซ้ำ ไม่มีไฟล์กำพร้า) · ครั้งละ 500 สูงสุด 10 รอบ */
async function deleteWhere(ctx: Ctx, where: string, ...params: unknown[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < 10; i++) {
    const rows = await all<{ id: string; r2_key: string }>(ctx.db, `SELECT id, r2_key FROM stt_pairs WHERE ${where} LIMIT 500`, ...params);
    if (!rows.length) break;
    const b = ctx.env.VOICE_REC;
    if (!b) throw new AppError("voice_rec_unavailable", 503); // ไม่มี bucket = ลบแถวไม่ได้ (ไฟล์จะกำพร้า) → ให้ลองใหม่
    await b.delete(rows.map((r) => r.r2_key));
    await ctx.db.batch(rows.map((r) => ctx.db.prepare("DELETE FROM stt_pairs WHERE id = ?").bind(r.id)));
    total += rows.length;
    if (rows.length < 500) break;
  }
  return total;
}

/** #lao-record-verify: ลบร่างหน้าอัด (R2 ก่อน D1) */
export async function deleteDrafts(ctx: Ctx, where: string, ...params: unknown[]): Promise<number> {
  const rows = await all<{ id: string; r2_key: string }>(ctx.db, `SELECT id, r2_key FROM stt_lab_drafts WHERE ${where} LIMIT 500`, ...params);
  if (!rows.length) return 0;
  const b = ctx.env.VOICE_REC;
  if (!b) throw new AppError("voice_rec_unavailable", 503);
  await b.delete(rows.map((r) => r.r2_key));
  await ctx.db.batch(rows.map((r) => ctx.db.prepare("DELETE FROM stt_lab_drafts WHERE id = ?").bind(r.id)));
  return rows.length;
}

/** ลบบัญชี: ลบไฟล์ใน R2 ก่อน (แถวหายตาม ON DELETE CASCADE แต่ไฟล์ไม่หายเอง) · รวมร่างหน้าอัด */
export async function deleteUserPairs(ctx: Ctx, userId: string): Promise<number> {
  if (!ctx.env.VOICE_REC) return 0;
  await deleteDrafts(ctx, "user_id = ?", userId);
  return deleteWhere(ctx, "user_id = ?", userId);
}

/** cron รายชั่วโมง: ลบคู่ที่ครบอายุเก็บ · ไม่มี binding = ข้าม */
export async function purgeExpiredPairs(ctx: Ctx): Promise<number> {
  if (!ctx.env.VOICE_REC) return 0;
  return deleteWhere(ctx, "delete_after <= ?", ctx.now());
}
