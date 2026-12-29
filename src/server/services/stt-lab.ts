/**
 * #lao-record-verify (superapp-100): หน้าอัดเสียงลาว 40 ประโยค (ลิงก์เชิญเท่านั้น)
 * อ่านประโยค → ถอดเสียงทันที → ผู้อ่านกด "ถูก" หรือ "แก้คำ" → คู่เข้าชุดทดสอบลาวทันที (review approved) · แอดมินสุ่มตรวจ 10% (spot)
 * - ความยินยอม/สวิตช์/R2 เดียวกับ #stt-correct → prod ปิดจน Kelvin อนุมัติข้อความ (STT_PAIRS_ENABLED + VOICE_REC)
 * - ผู้อ่านต้องล็อกอิน + อายุ ≥ 18 (กติกาเดียวกับสาย: ไม่มีวันเกิด/ต่ำกว่า 18/ไทยต่ำกว่า 20 = ไม่ได้) + ติ๊กยืนยันอายุ
 * - token ลิงก์เก็บเป็น hash · แสดงครั้งเดียวตอนสร้าง · ถอน/หมดอายุได้
 * - โควตาถอดเสียงร่วมกับข้อความเสียง (≤ 40% ของ neurons ฟรี/วัน + ≤ 10 นาที/คน/วัน)
 */
import { requireActive, requireAppAdmin } from "../authz";
import { randomToken, sha256 } from "../auth/crypto";
import { isMinorForCalls } from "../calls/relay";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { audit } from "../safety/traffic";
import { LAO_SCRIPT, LAO_SCRIPT_REVIEW } from "../stt-lab/lao-script";
import { TH_SCRIPT, TH_SCRIPT_REVIEW } from "../stt-lab/th-script";
import { aiUsageToday } from "../translate/core";
import { STT_SHARE, STT_USER_SECONDS, runWhisper, sttTurboNeurons } from "../translate/stt";
import { sttPairConsentOk, STT_PAIR_CONSENT_VERSION, STT_PAIR_RETENTION_DAYS } from "@/consent/stt-pairs";
import { canStore, deleteDrafts, pairsEnabled, STT_PAIR_MAX_BYTES, sttPairsCapBytes, vocabFor } from "./stt-pairs";

const DAY = 86_400_000;
/** ภาษาที่หน้าอัดรองรับ (ลิงก์เชิญเก่า = lo) · th = ชุดวัดผู้ช่วยเสียง (#kool-voice-short) */
export const LAB_LANGS = ["lo", "th"] as const;
export type LabLang = (typeof LAB_LANGS)[number];
export const LAB_LANG: LabLang = "lo";
const scriptOf = (lang: string) => (lang === "th" ? { lines: TH_SCRIPT, review: TH_SCRIPT_REVIEW } : { lines: LAO_SCRIPT, review: LAO_SCRIPT_REVIEW });
export const LAB_DRAFT_TTL_MS = DAY;
export const LAB_INVITE_MAX_DAYS = 60;
/** สัดส่วนที่สุ่มให้แอดมินตรวจ (ค่าเริ่ม 10% · e2e ตั้ง 1 = ตรวจทุกคู่) */
export const spotRate = (ctx: Ctx) => Math.min(1, Math.max(0, Number(ctx.env.STT_LAB_SPOT_RATE ?? "0.1") || 0));
const MIMES = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/aac", "audio/wav"]);

type Invite = { id: string; label: string; expires_at: number; revoked_at: number | null; lang: string };
async function inviteOf(ctx: Ctx, token: string): Promise<Invite> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw notFound();
  const i = await first<Invite>(ctx.db, "SELECT id, label, expires_at, revoked_at, lang FROM stt_lab_invites WHERE token_hash = ?", await sha256(`lab:${token}`));
  if (!i || i.revoked_at || i.expires_at <= ctx.now()) throw notFound("invite_invalid");
  return i;
}

/** สถานะหน้าอัด: เปิดอยู่ไหม · ผู้เยาว์ · ยินยอมแล้ว · ประโยค + ทำแล้ว (ของคนนี้) */
export async function labStatus(ctx: Ctx, token: string) {
  const uid = await requireActive(ctx);
  const inv = await inviteOf(ctx, token);
  const sc = scriptOf(inv.lang);
  const minor = await isMinorForCalls(ctx.db, uid, ctx.now());
  const c = await first<{ consent_version: string }>(ctx.db, "SELECT consent_version FROM stt_pair_consent WHERE user_id = ?", uid);
  const done = await all<{ script_id: string }>(ctx.db, "SELECT DISTINCT script_id FROM stt_pairs WHERE user_id = ? AND source = 'lab' AND script_id IS NOT NULL", uid);
  const doneSet = new Set(done.map((d) => d.script_id));
  return {
    enabled: pairsEnabled(ctx),
    minor,
    consented: sttPairConsentOk(c?.consent_version),
    consent_version: STT_PAIR_CONSENT_VERSION,
    lang: inv.lang,
    script_review: sc.review,
    items: sc.lines.map((l) => ({ id: l.id, ref: l.ref, cat: l.cat, done: doneSet.has(l.id) })),
  };
}

async function mayRecord(ctx: Ctx, uid: string) {
  if (!pairsEnabled(ctx)) throw new AppError("stt_pairs_disabled", 503);
  if (await isMinorForCalls(ctx.db, uid, ctx.now())) throw forbidden("minor_not_allowed");
  if (!(await canStore(ctx, uid))) throw forbidden("consent_required");
}

/** อัด 1 ประโยค → ถอดเสียงลาว → เก็บเป็นร่าง (รอผู้อ่านกด ถูก/แก้คำ) */
export async function labTake(ctx: Ctx, token: string, input: { scriptId: string; durMs: number; mime: string; audio: ArrayBuffer }) {
  const uid = await requireActive(ctx);
  const inv = await inviteOf(ctx, token);
  await mayRecord(ctx, uid);
  const line = scriptOf(inv.lang).lines.find((l) => l.id === input.scriptId);
  if (!line) throw invalid("invalid_script");
  const type = input.mime.split(";")[0].trim().toLowerCase();
  if (!MIMES.has(type)) throw new AppError("file_type_not_allowed", 415);
  if (input.audio.byteLength === 0 || input.audio.byteLength > STT_PAIR_MAX_BYTES) throw new AppError("file_too_large", 413);
  const dur = Math.round(input.durMs);
  if (!Number.isFinite(dur) || dur < 500 || dur > 60_000) throw new AppError("voice_length_invalid", 422);
  const used = await first<{ n: number }>(ctx.db, "SELECT (SELECT coalesce(sum(bytes), 0) FROM stt_pairs) + (SELECT coalesce(sum(bytes), 0) FROM stt_lab_drafts) AS n");
  if ((used?.n ?? 0) + input.audio.byteLength > sttPairsCapBytes(ctx)) throw new AppError("storage_full", 507);
  // โควตาถอดเสียงเดียวกับข้อความเสียง
  const seconds = Math.ceil(dur / 1000);
  const usage = await aiUsageToday(ctx.db, ctx.now());
  const stt = (await first<{ n: number }>(ctx.db, "SELECT stt_neurons AS n FROM ai_usage_daily WHERE day = ?", usage.day))?.n ?? 0;
  const cost = sttTurboNeurons(seconds);
  if (usage.neurons + cost > usage.limit || stt + cost > usage.limit * STT_SHARE) throw new AppError("transcribe_quota", 429);
  const mine = (await first<{ seconds: number }>(ctx.db, "SELECT seconds FROM stt_user_daily WHERE day = ? AND user_id = ?", usage.day, uid))?.seconds ?? 0;
  if (mine + seconds > STT_USER_SECONDS) throw new AppError("transcribe_user_limit", 429);
  const vocab = await vocabFor(ctx.db, inv.lang);
  const text = (await runWhisper(ctx.env, input.audio, { lang: inv.lang, prompt: vocab.join(", ") || undefined })).trim().slice(0, 2000);
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO ai_usage_daily (day, neurons, requests, stt_neurons) VALUES (?1, ?2, 1, ?2) ON CONFLICT (day) DO UPDATE SET neurons = neurons + ?2, requests = requests + 1, stt_neurons = stt_neurons + ?2").bind(usage.day, cost),
    ctx.db.prepare("INSERT INTO stt_user_daily (day, user_id, seconds) VALUES (?, ?, ?) ON CONFLICT (day, user_id) DO UPDATE SET seconds = seconds + excluded.seconds").bind(usage.day, uid, seconds),
  ]);
  const id = uuid();
  const key = `stt/${id}`;
  await ctx.env.VOICE_REC!.put(key, input.audio, { httpMetadata: { contentType: type } });
  await run(
    ctx.db,
    "INSERT INTO stt_lab_drafts (id, user_id, invite_id, script_id, r2_key, mime, bytes, dur_ms, orig, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, uid, inv.id, line.id, key, type, input.audio.byteLength, dur, text, ctx.now(),
  );
  return { draft_id: id, text };
}

/** ผู้อ่านยืนยัน: text ว่าง = "ถูก" (ใช้คำถอดตามเดิม) · มีข้อความ = แก้คำ → เข้าชุดทดสอบทันที · สุ่ม spot ให้แอดมินตรวจ */
export async function labConfirm(ctx: Ctx, token: string, input: { draft_id?: string; text?: string | null }) {
  const uid = await requireActive(ctx);
  const inv = await inviteOf(ctx, token);
  await mayRecord(ctx, uid);
  const d = await first<{ id: string; script_id: string; r2_key: string; mime: string; bytes: number; dur_ms: number; orig: string }>(
    ctx.db,
    "SELECT id, script_id, r2_key, mime, bytes, dur_ms, orig FROM stt_lab_drafts WHERE id = ? AND user_id = ?",
    String(input.draft_id ?? ""), uid,
  );
  if (!d) throw notFound("draft_missing");
  const fixed = (input.text ?? "").replace(/\s+/g, " ").trim().slice(0, 2000) || d.orig;
  if (!fixed) throw invalid("invalid_text"); // ถอดได้ว่างและไม่ได้แก้ = ไม่มีคำอ้างอิง
  const now = ctx.now();
  const c = await first<{ consent_version: string }>(ctx.db, "SELECT consent_version FROM stt_pair_consent WHERE user_id = ?", uid);
  const spot = Math.random() < spotRate(ctx) ? 1 : 0;
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO stt_pairs (id, user_id, src_hash, lang, r2_key, mime, bytes, dur_ms, orig, fixed, consent_version, review, created_at, updated_at, delete_after, source, script_id, spot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, 'lab', ?, ?)`,
      )
      .bind(d.id, uid, await sha256(`lab:${d.id}`), inv.lang, d.r2_key, d.mime, d.bytes, d.dur_ms, d.orig, fixed, c?.consent_version ?? STT_PAIR_CONSENT_VERSION, now, now, now + STT_PAIR_RETENTION_DAYS * DAY, d.script_id, spot),
    ctx.db.prepare("DELETE FROM stt_lab_drafts WHERE id = ?").bind(d.id),
    ctx.db.prepare("UPDATE stt_lab_invites SET uses = uses + 1 WHERE id = ?").bind(inv.id),
  ]);
  return { ok: true, edited: fixed !== d.orig };
}

/** ทิ้งร่าง (อัดใหม่) */
export async function labDiscard(ctx: Ctx, token: string, draftId: string) {
  const uid = await requireActive(ctx);
  await inviteOf(ctx, token);
  const n = await deleteDrafts(ctx, "id = ? AND user_id = ?", draftId, uid);
  if (!n) throw notFound("draft_missing");
  return { ok: true };
}

/** cron: ร่างที่ไม่ได้ยืนยันใน 1 วัน */
export async function purgeLabDrafts(ctx: Ctx): Promise<number> {
  if (!ctx.env.VOICE_REC) return 0;
  return deleteDrafts(ctx, "created_at <= ?", ctx.now() - LAB_DRAFT_TTL_MS);
}

// ───────── แอดมิน: ลิงก์เชิญ ─────────
export async function createInvite(ctx: Ctx, input: { label?: string; days?: number; lang?: string }) {
  const admin = await requireAppAdmin(ctx);
  const label = String(input.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!label) throw invalid("invalid_label");
  const days = Math.min(LAB_INVITE_MAX_DAYS, Math.max(1, Math.round(Number(input.days ?? 14)) || 14));
  const lang = (LAB_LANGS as readonly string[]).includes(String(input.lang)) ? String(input.lang) : LAB_LANG;
  const token = randomToken(16);
  const id = uuid();
  const now = ctx.now();
  await run(ctx.db, "INSERT INTO stt_lab_invites (id, token_hash, label, created_by, created_at, expires_at, lang) VALUES (?, ?, ?, ?, ?, ?, ?)", id, await sha256(`lab:${token}`), label, admin, now, now + days * DAY, lang);
  await audit(ctx, "stt_lab_invite_create", { id, days, lang });
  return { id, label, lang, expires_at: now + days * DAY, path: `/voice-lab/${token}` }; // token แสดงครั้งเดียว
}
export async function listInvites(ctx: Ctx) {
  await requireAppAdmin(ctx);
  return {
    invites: await all<{ id: string; label: string; created_at: number; expires_at: number; revoked_at: number | null; uses: number; lang: string }>(
      ctx.db,
      "SELECT id, label, created_at, expires_at, revoked_at, uses, lang FROM stt_lab_invites ORDER BY created_at DESC LIMIT 100",
    ),
  };
}
export async function revokeInvite(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  const r = await run(ctx.db, "UPDATE stt_lab_invites SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", ctx.now(), id);
  if (!r.meta.changes) throw notFound();
  await audit(ctx, "stt_lab_invite_revoke", { id });
  return { ok: true };
}
