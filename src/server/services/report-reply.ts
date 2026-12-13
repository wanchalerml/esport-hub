/**
 * #report-reply (superapp-80 · Kelvin 00:41 + 00:53 + 00:54 11 ธ.ค. 2569)
 * - แอดมินตอบเรื่องแจ้งปัญหา → ข้อความจาก "ทีม Arena" เข้าแชทผู้ช่วยของผู้แจ้ง (ห้องปักหมุดบนสุด · ไม่สร้างบัญชีปลอม/ไม่ข้ามกติกา DM)
 * - ข้อความสำเร็จรูป (แปลตามภาษาแอปของผู้แจ้ง 6 ภาษา) หรือพิมพ์เอง · บันทึก replied_at ในเรื่องนั้น
 * - "แก้แล้ว" = เรื่อง → แก้แล้ว + ปุ่ม [ใช้ได้แล้ว] [ยังไม่ได้] ในแชทผู้แจ้ง
 *   · ใช้ได้แล้ว = outcome confirmed · ยังไม่ได้ = not_fixed + เปิดเรื่องกลับ (ใหม่ · ขึ้นหน้าคิว) + แนบรูปหน้าจอใหม่ได้ (R2 REPORTS เดิม)
 *   · ไม่กดใน 3 วัน = auto_closed (cron) — เก็บแยกจาก confirmed ให้สถิติตรง
 *   · ปิดอัตโนมัติแล้วคนเดิมแจ้งหน้าเดิมซ้ำใน 14 วัน = เปิดเรื่องเดิมกลับ (not_fixed)
 */
import { safeEqual, sha256 } from "../auth/crypto";
import { requireAppAdmin, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, invalid, notFound } from "../errors";
import { isLocale, defaultLocale } from "@/i18n/dict";
import { loadLocale } from "@/i18n/load";
import { REPORT_DAILY_BYTES, REPORT_DAILY_IMAGES, REPORT_MAX_IMAGE_BYTES, REPORT_MAX_IMAGES, sniffImage } from "./report-problem";
import { groupIdsOf } from "./report-dedupe";
import { postSystemMessage, postTeamMessage } from "./support";

export const REPLY_TEMPLATES = ["fixed", "looking", "need_info", "thanks"] as const;
export type ReplyTemplate = (typeof REPLY_TEMPLATES)[number];
export const AUTO_CLOSE_MS = 3 * 24 * 3600_000;
export const REOPEN_WINDOW_MS = 14 * 24 * 3600_000;
const DAY = 24 * 3600_000;

type FbRow = { id: string; user_id: string | null; state: string; outcome: string | null; fixed_notice_at: number | null };

async function reporterLocale(ctx: Ctx, uid: string) {
  const p = await first<{ ui_locale: string | null }>(ctx.db, "SELECT ui_locale FROM profiles WHERE id = ?", uid);
  return isLocale(p?.ui_locale) ? p!.ui_locale : defaultLocale;
}

/** แอดมิน: ตอบผู้แจ้ง (template หรือข้อความเอง) · #report-dedupe: ตอบที่หัวกลุ่ม = ทุกคนในกลุ่ม (1 ข้อความ/คน · ภาษาของแต่ละคน) */
export async function replyToReport(ctx: Ctx, id: string, input: { template?: unknown; text?: unknown }) {
  const admin = await requireAppAdmin(ctx);
  const head = await first<FbRow>(ctx.db, "SELECT id, user_id, state, outcome, fixed_notice_at FROM feedback WHERE id = ? AND kind = 'bug'", id);
  if (!head) throw notFound();
  const template = REPLY_TEMPLATES.find((t) => t === input.template) ?? null;
  const own = String(input.text ?? "").trim().slice(0, 2000);
  if (!template && !own) throw invalid("empty");
  const ids = await groupIdsOf(ctx, id);
  const rows = await all<FbRow>(ctx.db, `SELECT id, user_id, state, outcome, fixed_notice_at FROM feedback WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY id = ? DESC, created_at`, ...ids, id);
  const alive = new Set(
    (await all<{ id: string }>(ctx.db, `SELECT id FROM users WHERE id IN (${rows.map(() => "?").join(",")})`, ...rows.map((r) => r.user_id ?? ""))).map((r) => r.id),
  );
  if (!rows.some((r) => r.user_id && alive.has(r.user_id))) throw new AppError("reporter_gone", 409);
  const kind = template === "fixed" ? "fixed" : null;
  const now = ctx.now();
  const told = new Set<string>();
  let sent = 0;
  for (const fb of rows) {
    const uid = fb.user_id;
    if (uid && alive.has(uid) && !told.has(uid)) {
      told.add(uid);
      let content = own;
      if (template && !own) content = (await loadLocale(await reporterLocale(ctx, uid))).u.reportReply.templates[template];
      await postTeamMessage(ctx, uid, content, { id: fb.id, kind }, admin);
      sent++;
    }
    if (kind === "fixed") {
      await run(ctx.db, "UPDATE feedback SET replied_at = ?, fixed_notice_at = ?, outcome = NULL, outcome_at = NULL, state = 'fixed', status = 'done', state_at = ?, state_by = ? WHERE id = ?", now, now, now, admin, fb.id);
    } else {
      await run(ctx.db, "UPDATE feedback SET replied_at = ?, state = CASE state WHEN 'new' THEN 'reviewing' ELSE state END, state_at = CASE state WHEN 'new' THEN ? ELSE state_at END WHERE id = ?", now, now, fb.id);
    }
  }
  return { ok: true, sent };
}

async function myFixedReport(ctx: Ctx, id: string) {
  const uid = requireUser(ctx);
  const fb = await first<FbRow>(ctx.db, "SELECT id, user_id, state, outcome, fixed_notice_at FROM feedback WHERE id = ? AND kind = 'bug'", id);
  if (!fb || fb.user_id !== uid) throw notFound(); // เรื่องของคนอื่น = ไม่มี
  if (!fb.fixed_notice_at) throw new AppError("not_fixed_yet", 409);
  return { uid, fb };
}

/** ผู้แจ้ง: [ใช้ได้แล้ว] */
export async function confirmFixed(ctx: Ctx, id: string) {
  const { fb } = await myFixedReport(ctx, id);
  if (fb.outcome === "confirmed") return { ok: true };
  await run(ctx.db, "UPDATE feedback SET outcome = 'confirmed', outcome_at = ?, state = 'fixed', status = 'done' WHERE id = ?", ctx.now(), fb.id);
  return { ok: true };
}

/** ผู้แจ้ง: [ยังไม่ได้] + ข้อความสั้น + รูปหน้าจอใหม่ ≤ 3 → เปิดเรื่องกลับ ขึ้นหน้าคิว */
export async function reportNotFixed(ctx: Ctx, id: string, input: { note?: string | null; images: Uint8Array[] }) {
  const { uid, fb } = await myFixedReport(ctx, id);
  const note = String(input.note ?? "").trim().slice(0, 1000) || null;
  if (input.images.length > REPORT_MAX_IMAGES) throw invalid("too_many_images");
  const imgs = input.images.map((b) => {
    if (b.byteLength === 0 || b.byteLength > REPORT_MAX_IMAGE_BYTES) throw new AppError("file_too_large", 413);
    const mime = sniffImage(b);
    if (!mime) throw new AppError("unsupported_type", 415);
    return { b, mime };
  });
  const now = ctx.now();
  if (imgs.length) {
    // เพดานรูปต่อวันเดียวกับแจ้งปัญหา (รวมรูปเดิม + รูปอาการล่าสุด)
    const a = await first<{ c: number; b: number }>(ctx.db, "SELECT count(*) AS c, coalesce(sum(i.size), 0) AS b FROM feedback_images i JOIN feedback f ON f.id = i.feedback_id WHERE f.user_id = ? AND i.created_at > ?", uid, now - DAY);
    const b = await first<{ c: number; b: number }>(ctx.db, "SELECT count(*) AS c, coalesce(sum(i.size), 0) AS b FROM feedback_followup_images i JOIN feedback_followups x ON x.id = i.followup_id WHERE x.user_id = ? AND i.created_at > ?", uid, now - DAY);
    const add = imgs.reduce((s, x) => s + x.b.byteLength, 0);
    if ((a?.c ?? 0) + (b?.c ?? 0) + imgs.length > REPORT_DAILY_IMAGES || (a?.b ?? 0) + (b?.b ?? 0) + add > REPORT_DAILY_BYTES) throw new AppError("image_daily_limit", 429);
  }
  const fid = uuid();
  await run(ctx.db, "INSERT INTO feedback_followups (id, feedback_id, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)", fid, fb.id, uid, note, now);
  const bucket = ctx.env.REPORTS;
  let n = 0;
  for (const { b, mime } of imgs) {
    n++;
    const key = `report/${fb.id}/f/${fid}/${n}`;
    if (bucket) await bucket.put(key, b, { httpMetadata: { contentType: mime } });
    await run(ctx.db, "INSERT INTO feedback_followup_images (followup_id, n, mime, size, r2_key, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", fid, n, mime, b.byteLength, bucket ? key : null, bucket ? null : b, now);
  }
  await run(ctx.db, "UPDATE feedback SET outcome = 'not_fixed', outcome_at = ?, state = 'new', status = 'open', reopened_at = ?, state_at = ? WHERE id = ?", now, now, now, fb.id);
  // #report-dedupe: สมาชิกกลุ่มบอกยังไม่ได้ = หัวกลุ่มกลับขึ้นคิวด้วย
  await run(ctx.db, "UPDATE feedback SET state = 'new', status = 'open', reopened_at = ?, state_at = ? WHERE id = (SELECT group_id FROM feedback WHERE id = ?)", now, now, fb.id);
  const { u } = await loadLocale(await reporterLocale(ctx, uid));
  await postSystemMessage(ctx, uid, u.reportReply.notFixedSent);
  return { ok: true, followup: fid, images: n };
}

/** cron: "แก้แล้ว" ไม่มีใครกดใน 3 วัน = ปิดอัตโนมัติ (เหตุแยก) */
export async function autoCloseReports(ctx: Ctx): Promise<number> {
  const r = await run(ctx.db, "UPDATE feedback SET outcome = 'auto_closed', outcome_at = ? WHERE outcome IS NULL AND fixed_notice_at IS NOT NULL AND fixed_notice_at < ?", ctx.now(), ctx.now() - AUTO_CLOSE_MS);
  return r.meta?.changes ?? 0;
}

/** แจ้งใหม่: คนเดิม หน้าเดิม หลังปิดอัตโนมัติไม่เกิน 14 วัน = เปิดเรื่องเดิมกลับ (นับว่ายังไม่ได้) · คืน id เรื่องที่เปิดกลับ */
export async function reopenOnRepeat(ctx: Ctx, newId: string): Promise<string | null> {
  const uid = requireUser(ctx);
  const cur = await first<{ page: string | null }>(ctx.db, "SELECT page FROM feedback WHERE id = ? AND user_id = ?", newId, uid);
  if (!cur) return null;
  const page = cur.page;
  const old = await first<{ id: string }>(
    ctx.db,
    `SELECT id FROM feedback WHERE user_id = ? AND id <> ? AND kind = 'bug' AND outcome = 'auto_closed' AND outcome_at > ? AND coalesce(page, '') = coalesce(?, '')
     ORDER BY outcome_at DESC LIMIT 1`,
    uid,
    newId,
    ctx.now() - REOPEN_WINDOW_MS,
    page,
  );
  if (!old) return null;
  const now = ctx.now();
  await run(ctx.db, "UPDATE feedback SET outcome = 'not_fixed', outcome_at = ?, state = 'new', status = 'open', reopened_at = ?, state_at = ? WHERE id = ?", now, now, now, old.id);
  return old.id;
}

/** แอดมิน: อาการล่าสุด (ข้อความ + จำนวนรูป) ของแต่ละเรื่อง */
export async function followupsOf(ctx: Ctx, ids: string[]) {
  await requireAppAdmin(ctx);
  if (!ids.length) return new Map<string, { id: string; note: string | null; created_at: number; images: number }[]>();
  const rows = await all<{ id: string; feedback_id: string; note: string | null; created_at: number; images: number }>(
    ctx.db,
    `SELECT x.id, x.feedback_id, x.note, x.created_at, (SELECT count(*) FROM feedback_followup_images i WHERE i.followup_id = x.id) AS images
       FROM feedback_followups x WHERE x.feedback_id IN (${ids.map(() => "?").join(",")}) ORDER BY x.created_at DESC`,
    ...ids,
  );
  const m = new Map<string, { id: string; note: string | null; created_at: number; images: number }[]>();
  for (const r of rows) m.set(r.feedback_id, [...(m.get(r.feedback_id) ?? []), { id: r.id, note: r.note, created_at: r.created_at, images: r.images }]);
  return m;
}

/** แอดมินเท่านั้น: รูปอาการล่าสุด 1 รูป */
export async function followupImage(ctx: Ctx, followupId: string, n: number): Promise<{ mime: string; body: ArrayBuffer | ReadableStream }> {
  await requireAppAdmin(ctx);
  const r = await first<{ mime: string; r2_key: string | null; data: ArrayBuffer | number[] | null }>(ctx.db, "SELECT mime, r2_key, data FROM feedback_followup_images WHERE followup_id = ? AND n = ?", followupId, n);
  if (!r) throw notFound();
  if (r.r2_key) {
    const o = await ctx.env.REPORTS?.get(r.r2_key);
    if (!o) throw notFound();
    return { mime: r.mime, body: o.body };
  }
  if (!r.data) throw notFound();
  const bytes = r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data as ArrayLike<number>);
  return { mime: r.mime, body: bytes.buffer as ArrayBuffer };
}

/** cron: รูปอาการล่าสุดเกิน 30 วัน (คู่กับ cleanupReportImages) */
export async function cleanupFollowupImages(ctx: Ctx, keepDays = 30): Promise<number> {
  const cut = ctx.now() - keepDays * DAY;
  const old = await all<{ r2_key: string | null }>(ctx.db, "SELECT r2_key FROM feedback_followup_images WHERE created_at < ? LIMIT 300", cut);
  const keys = old.map((o) => o.r2_key).filter((k): k is string => !!k);
  if (keys.length && ctx.env.REPORTS) await ctx.env.REPORTS.delete(keys);
  await run(ctx.db, "DELETE FROM feedback_followup_images WHERE created_at < ?", cut);
  return old.length;
}

/**
 * #report-auto-close (superapp-81): deploy production ผ่าน smoke แล้ว → GitHub Actions ส่งข้อความ PR/commit ที่ขึ้นรอบนั้นมา
 * - หา "Fixes report #<รหัส>" (รหัสเต็มหรือ 8 ตัวแรกขึ้นไป · ตรงเรื่องเดียวเท่านั้น)
 * - เรื่องนั้น → แก้แล้ว (fixed_deploy = ref) + ข้อความ "แก้แล้ว" พร้อมปุ่มยืนยันในแชทผู้แจ้ง (ภาษาของผู้แจ้ง)
 * - ซ้ำได้ไม่แจ้งซ้ำ: แจ้งแล้ว (fixed_notice_at) และยังไม่ถูกเปิดกลับ = ข้าม · deploy/smoke ไม่ผ่าน = workflow ไม่เรียก = ไม่ปิด
 * - Bearer REPORT_DEPLOY_KEY (Worker secret + GitHub secret ชื่อเดียวกัน · ≥ 32 ตัว · ไม่ตั้ง = ปิดใช้)
 */
export const FIXES_MAX = 20;
const FIXES_RE = /\bfix(?:e[sd])?\s+report\s+#([0-9a-f]{8}(?:[0-9a-f-]{0,28}))\b/gi;

export function parseFixesRefs(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.slice(0, 50_000).matchAll(FIXES_RE)) {
    out.add(m[1].toLowerCase());
    if (out.size >= FIXES_MAX) break;
  }
  return [...out];
}

export async function deployKeyOk(env: Ctx["env"], header: string | null): Promise<boolean> {
  const key = env.REPORT_DEPLOY_KEY;
  const m = header?.match(/^Bearer (.+)$/);
  if (!key || key.length < 32 || !m) return false;
  return safeEqual(await sha256(m[1]), await sha256(key));
}

export async function closeByDeploy(ctx: Ctx, input: { text?: unknown; ref?: unknown }) {
  const text = typeof input.text === "string" ? input.text : "";
  const ref = typeof input.ref === "string" && /^[A-Za-z0-9#@._:/-]{1,80}$/.test(input.ref) ? input.ref : null;
  if (!ref) throw invalid("invalid_ref");
  const closed: string[] = [];
  const skipped: string[] = [];
  const missing: string[] = [];
  const told = new Set<string>();
  for (const r of parseFixesRefs(text)) {
    const hits = await all<FbRow>(ctx.db, "SELECT id, user_id, state, outcome, fixed_notice_at FROM feedback WHERE kind = 'bug' AND id LIKE ? LIMIT 2", `${r.replace(/[%_]/g, "")}%`);
    if (hits.length !== 1) {
      missing.push(r);
      continue;
    }
    // #report-dedupe: รหัสใดในกลุ่มก็ได้ = ปิดทั้งกลุ่ม
    for (const gid of await groupIdsOf(ctx, hits[0].id)) {
      const fb = (await first<FbRow>(ctx.db, "SELECT id, user_id, state, outcome, fixed_notice_at FROM feedback WHERE id = ?", gid))!;
      if (closed.includes(fb.id) || skipped.includes(fb.id)) continue;
      if (fb.fixed_notice_at && fb.state === "fixed") {
        skipped.push(fb.id);
        continue;
      }
      const now = ctx.now();
      const alive = fb.user_id ? await first(ctx.db, "SELECT 1 AS x FROM users WHERE id = ?", fb.user_id) : null;
      if (alive && fb.user_id && !told.has(fb.user_id)) {
        told.add(fb.user_id);
        const { u } = await loadLocale(await reporterLocale(ctx, fb.user_id));
        await postTeamMessage(ctx, fb.user_id, u.reportReply.templates.fixed, { id: fb.id, kind: "fixed" }, null);
      }
      await run(
        ctx.db,
        "UPDATE feedback SET state = 'fixed', status = 'done', state_at = ?, state_by = NULL, fixed_deploy = ?, fixed_notice_at = ?, replied_at = coalesce(?, replied_at), outcome = NULL, outcome_at = NULL WHERE id = ?",
        now,
        ref,
        alive ? now : null,
        alive ? now : null,
        fb.id,
      );
      closed.push(fb.id);
    }
  }
  return { closed, skipped, missing };
}
