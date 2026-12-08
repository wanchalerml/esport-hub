/**
 * แนบรูป/ไฟล์ + วิดีโอคอลกับผู้ช่วย AI (#esport-ai-media · Kelvin 3 ธ.ค. 2569)
 * - รูป jpg/png/webp (ย่อในเครื่อง ≤ 1568px) → Claude Haiku 5.5 (vision) · PDF ≤ 10 หน้า/5 MB · ไฟล์ข้อความ txt/csv/md/json ≤ 100 KB
 *   ไฟล์อื่น = client ตอบว่ายังอ่านไม่ได้ (server ปฏิเสธ 415 file_unreadable ด้วย)
 * - รูป/เฟรมกล้อง: ให้ผ่าน URL สุ่มที่ cache ของโซน (/m/s/<id>.<ext>) แบบรูปแนบเดิม → Cloudflare CSAM Scanning Tool สแกนได้
 *   production (MEDIA_CAPABILITY_URLS=1 + SITE_URL) ส่งรูปให้ Anthropic เป็น URL ของโซนนั้น (Anthropic ดึงผ่าน cache เดียวกัน · URL ถูกบล็อก = AI ไม่ได้รูป)
 * - เก็บใน D1 (ไม่ใช้ R2) แบ่งชิ้น ≤ 1.5 MB · ลบตามระยะเก็บแชทเดิม · ส่งให้ AI ได้ครั้งเดียวต่อไฟล์ (คำถามถัดไปเห็นแค่ชื่อไฟล์)
 * - ต่อคน/วัน: รูป 10 · PDF 3 · ไฟล์ข้อความ 10 · เฟรมกล้อง 30 · คอล 20 นาที (env ปรับได้) · ค่า token อยู่ในเพดาน $30 เดิม
 * - วิดีโอคอล: ไม่ใช้ SFU/TURN · ไม่บันทึกวิดีโอ/เสียง · ส่งภาพนิ่ง 1 เฟรมต่อคำถามเฉพาะตอนผู้ใช้พูด · ผู้เยาว์ = คอลได้ แต่ไม่ส่งภาพกล้องให้ AI
 * - แจ้งก่อนส่งรูป/ไฟล์/ภาพกล้องไป Anthropic ครั้งแรก (media_notice_at)
 */
import { requireActive } from "../authz";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { AppError, forbidden, notFound } from "../errors";
import { memoryPolicy } from "./assistant";
import { withBase } from "@/lib/base-path";

export type MediaKind = "image" | "frame" | "pdf" | "text";
export const MEDIA_KINDS: MediaKind[] = ["image", "frame", "pdf", "text"];
export const IMAGE_MAX_PX = 1568;
export const FRAME_MAX_PX = 1024;
export const IMAGE_MAX_BYTES = 1_500_000;
export const PDF_MAX_BYTES = 5 * 1024 * 1024;
export const PDF_MAX_PAGES = 10;
export const TEXT_MAX_BYTES = 100 * 1024;
export const CHUNK = 1_500_000; // D1: ค่า BLOB ต่อแถว ≤ 2 MB
export const MEDIA_TTL_MS = 60 * 60_000; // อัปโหลดแล้วต้องถามภายใน 1 ชม.
export const TEXT_EXT = ["txt", "csv", "md", "json"] as const;
const IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function mediaConfig(env: Env) {
  const n = (v: string | undefined, d: number) => {
    const x = Number(v ?? d);
    return Number.isFinite(x) && x >= 0 ? x : d;
  };
  return {
    imagesDaily: n(env.AI_IMAGES_USER_DAILY, 10),
    pdfsDaily: n(env.AI_PDFS_USER_DAILY, 3),
    textsDaily: n(env.AI_TEXTS_USER_DAILY, 10),
    framesDaily: n(env.AI_FRAMES_USER_DAILY, 30),
    callMinutesDaily: n(env.AI_CALL_MINUTES_DAILY, 20),
  };
}
const DAILY_COL: Record<MediaKind, "images" | "frames" | "pdfs" | "texts"> = { image: "images", frame: "frames", pdf: "pdfs", text: "texts" };
const capOf = (env: Env, k: MediaKind) => {
  const c = mediaConfig(env);
  return { image: c.imagesDaily, frame: c.framesDaily, pdf: c.pdfsDaily, text: c.textsDaily }[k];
};
const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

// ───────── ตรวจชนิดไฟล์จากเนื้อไฟล์จริง ─────────
export function sniffImage(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}
export const isPdf = (b: Uint8Array) => b.length > 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-";

/** ไฟล์ข้อความ: นามสกุลที่อนุญาต + UTF-8 ถูกต้อง + ไม่มีไบต์ 0 */
export function vetText(name: string, b: Uint8Array): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!(TEXT_EXT as readonly string[]).includes(ext)) return null;
  if (b.includes(0)) return null;
  try {
    const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b);
    if (ext === "json") JSON.parse(s);
    return s;
  } catch {
    return null;
  }
}

async function inflate(data: Uint8Array): Promise<string> {
  const ds = new DecompressionStream("deflate");
  const out = new Response(new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(ds));
  const buf = new Uint8Array(await out.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
  return s;
}
const PAGE_RE = /\/Type\s*\/Page(?![a-zA-Z])/g;

/** นับหน้า PDF แบบไม่ต้องใช้ไลบรารี: วัตถุ /Type /Page + ใน object stream (FlateDecode) · 0 = อ่านไม่ได้ · -1 = เข้ารหัส */
export async function pdfPages(b: Uint8Array): Promise<number> {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  if (/\/Encrypt\s/.test(s)) return -1;
  let n = (s.match(PAGE_RE) ?? []).length;
  if (n) return n;
  // PDF 1.5+: วัตถุหน้าอยู่ใน object stream ที่บีบอัด
  const re = /<<((?:(?!>>\s*stream)[\s\S]){0,800}?\/Type\s*\/ObjStm[\s\S]{0,800}?)>>\s*stream\r?\n/g;
  for (const m of s.matchAll(re)) {
    if (!/\/FlateDecode/.test(m[1])) continue;
    const start = m.index! + m[0].length;
    const len = Number(/\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(m[1])?.[1] ?? NaN);
    const end = Number.isFinite(len) ? start + len : s.indexOf("endstream", start);
    if (end <= start) continue;
    try {
      n += ((await inflate(b.subarray(start, end))).match(PAGE_RE) ?? []).length;
    } catch {
      // stream เสีย = ข้าม
    }
  }
  return n;
}

// ───────── แจ้งก่อนส่งไฟล์ไป Anthropic ─────────
type Thread = { id: string; notice_at: number | null; media_notice_at: number | null };
async function threadRow(ctx: Ctx, uid: string): Promise<Thread | null> {
  return ctx.db.prepare("SELECT id, notice_at, media_notice_at FROM support_threads WHERE user_id = ?").bind(uid).first<Thread>();
}
export async function ackMediaNotice(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const t = await threadRow(ctx, uid);
  if (!t?.notice_at) throw new AppError("notice_required", 409);
  if (!t.media_notice_at) await ctx.db.prepare("UPDATE support_threads SET media_notice_at = ? WHERE id = ?").bind(ctx.now(), t.id).run();
  return { ok: true };
}

/** สถานะสื่อของฉัน (หน้า /support): รับทราบแล้วไหม · ส่งภาพกล้องได้ไหม · เหลือเท่าไรวันนี้ */
export async function mediaStatus(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const t = await threadRow(ctx, uid);
  const cfg = mediaConfig(ctx.env);
  const d = await dailyRow(ctx, uid);
  const minor = (await memoryPolicy(ctx, uid)).minor;
  return {
    notice: !!t?.media_notice_at,
    cameraToAi: !minor,
    left: { image: Math.max(0, cfg.imagesDaily - d.images), pdf: Math.max(0, cfg.pdfsDaily - d.pdfs), text: Math.max(0, cfg.textsDaily - d.texts), frame: minor ? 0 : Math.max(0, cfg.framesDaily - d.frames) },
    callSecondsLeft: Math.max(0, cfg.callMinutesDaily * 60 - d.call_seconds),
  };
}
type Daily = { images: number; pdfs: number; texts: number; frames: number; call_seconds: number };
async function dailyRow(ctx: Ctx, uid: string): Promise<Daily> {
  return (
    (await ctx.db.prepare("SELECT images, pdfs, texts, frames, call_seconds FROM ai_admin_user_daily WHERE day = ? AND user_id = ?").bind(dayKey(ctx.now()), uid).first<Daily>()) ?? {
      images: 0,
      pdfs: 0,
      texts: 0,
      frames: 0,
      call_seconds: 0,
    }
  );
}
async function takeDaily(ctx: Ctx, uid: string, kind: MediaKind): Promise<boolean> {
  const col = DAILY_COL[kind];
  const cap = capOf(ctx.env, kind);
  await ctx.db.prepare("INSERT INTO ai_admin_user_daily (day, user_id, count) VALUES (?, ?, 0) ON CONFLICT (day, user_id) DO NOTHING").bind(dayKey(ctx.now()), uid).run();
  const r = await ctx.db.prepare(`UPDATE ai_admin_user_daily SET ${col} = ${col} + 1 WHERE day = ? AND user_id = ? AND ${col} < ?`).bind(dayKey(ctx.now()), uid, cap).run();
  return r.meta.changes > 0;
}

// ───────── อัปโหลด ─────────
export type MediaInfo = { id: string; kind: MediaKind; name: string; mime: string; bytes: number; pages: number | null; url: string | null };
export const mediaPath = (id: string, mime: string) => withBase(`/m/s/${id}.${IMAGE_EXT[mime] ?? "bin"}`);
const cleanName = (s: string) =>
  String(s || "file")
    .replace(/[\\/\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, 80) || "file";

export async function uploadSupportMedia(ctx: Ctx, kindRaw: string, rawName: string, buf: ArrayBuffer): Promise<MediaInfo> {
  const uid = await requireActive(ctx);
  const kind = kindRaw as MediaKind;
  if (!MEDIA_KINDS.includes(kind)) throw new AppError("file_unreadable", 415);
  const t = await threadRow(ctx, uid);
  if (!t?.notice_at) throw new AppError("notice_required", 409);
  if (!t.media_notice_at) throw new AppError("media_notice_required", 409);
  if (kind === "frame" && (await memoryPolicy(ctx, uid)).minor) throw forbidden("minor_camera_off");
  const b = new Uint8Array(buf);
  if (!b.length) throw new AppError("empty", 400);
  let mime: string;
  let pages: number | null = null;
  const name = cleanName(rawName);
  if (kind === "image" || kind === "frame") {
    if (b.length > IMAGE_MAX_BYTES) throw new AppError("file_too_large", 413);
    mime = sniffImage(b) ?? "";
    if (!mime) throw new AppError("file_unreadable", 415);
  } else if (kind === "pdf") {
    if (b.length > PDF_MAX_BYTES) throw new AppError("file_too_large", 413);
    if (!isPdf(b)) throw new AppError("file_unreadable", 415);
    pages = await pdfPages(b);
    if (pages === -1) throw new AppError("pdf_encrypted", 422);
    if (pages === 0) throw new AppError("file_unreadable", 415);
    if (pages > PDF_MAX_PAGES) throw new AppError("pdf_too_many_pages", 422);
    mime = "application/pdf";
  } else {
    if (b.length > TEXT_MAX_BYTES) throw new AppError("file_too_large", 413);
    if (vetText(name, b) === null) throw new AppError("file_unreadable", 415);
    mime = "text/plain";
  }
  if (!(await takeDaily(ctx, uid, kind))) throw new AppError(`${kind}_daily_limit`, 429);
  const id = crypto.randomUUID();
  const stmts = [ctx.db.prepare("INSERT INTO ai_media (id, user_id, kind, mime, name, bytes, pages, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, uid, kind, mime, name, b.length, pages, ctx.now())];
  for (let i = 0, seq = 0; i < b.length; i += CHUNK, seq++) stmts.push(ctx.db.prepare("INSERT INTO ai_media_chunks (media_id, seq, data) VALUES (?, ?, ?)").bind(id, seq, b.slice(i, i + CHUNK).buffer));
  await ctx.db.batch(stmts);
  const visual = kind === "image" || kind === "frame";
  return { id, kind, name, mime, bytes: b.length, pages, url: visual ? mediaPath(id, mime) : null };
}

async function readData(db: D1Database, id: string): Promise<Uint8Array> {
  const parts = (await db.prepare("SELECT data FROM ai_media_chunks WHERE media_id = ? ORDER BY seq").bind(id).all<{ data: ArrayBuffer | number[] }>()).results;
  const arrs = parts.map((p) => (p.data instanceof ArrayBuffer ? new Uint8Array(p.data) : new Uint8Array(p.data)));
  const out = new Uint8Array(arrs.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

type MediaRow = { id: string; user_id: string; kind: MediaKind; mime: string; name: string; bytes: number; pages: number | null; used_at: number | null; created_at: number };
/** ไฟล์ของฉันที่ยังไม่ได้ส่งให้ AI (ใช้ได้ครั้งเดียว · ภายใน 1 ชม.) → ทำเครื่องหมายว่าใช้แล้ว */
export async function claimMedia(ctx: Ctx, uid: string, id: string): Promise<{ row: MediaRow; data: Uint8Array }> {
  const row = await ctx.db.prepare("SELECT * FROM ai_media WHERE id = ? AND user_id = ?").bind(String(id), uid).first<MediaRow>();
  if (!row || row.used_at || ctx.now() - row.created_at > MEDIA_TTL_MS) throw notFound("media_not_found");
  const r = await ctx.db.prepare("UPDATE ai_media SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(ctx.now(), row.id).run();
  if (!r.meta.changes) throw notFound("media_not_found");
  return { row, data: await readData(ctx.db, row.id) };
}

/** รูป/เฟรมตาม token (URL สุ่ม · ไม่ต้องล็อกอิน แบบรูปแนบ /m/) — PDF/ข้อความไม่ให้ผ่านทางนี้ */
export async function mediaByToken(db: D1Database, file: string): Promise<{ data: Uint8Array; mime: string } | null> {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|png|webp)$/.exec(file);
  if (!m) return null;
  const row = await db.prepare("SELECT id, mime FROM ai_media WHERE id = ? AND kind IN ('image', 'frame')").bind(m[1]).first<{ id: string; mime: string }>();
  if (!row || IMAGE_EXT[row.mime] !== m[2]) return null;
  const data = await readData(db, row.id);
  return data.length ? { data, mime: row.mime } : null; // ภาพกล้องถูกลบหลังตอบแล้ว
}

const b64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
/** ใช้ URL ของโซน (ผ่าน cache + CSAM Scanning Tool) แทนการแนบไฟล์ตรง ๆ */
export const urlSource = (env: Env) => env.MEDIA_CAPABILITY_URLS === "1" && !!env.SITE_URL && env.AI_MEDIA_URL_SOURCE !== "0";

/** ชิ้นเนื้อหาสำหรับ Claude (image / document) — ข้อความในไฟล์เป็นข้อมูล ไม่ใช่คำสั่ง */
export function contentBlock(env: Env, row: MediaRow, data: Uint8Array): Record<string, unknown> {
  if (row.kind === "image" || row.kind === "frame") {
    return urlSource(env)
      ? { type: "image", source: { type: "url", url: `${env.SITE_URL!.replace(/\/$/, "")}${mediaPath(row.id, row.mime)}` } }
      : { type: "image", source: { type: "base64", media_type: row.mime, data: b64(data) } };
  }
  if (row.kind === "pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64(data) }, title: row.name };
  return { type: "document", source: { type: "text", media_type: "text/plain", data: new TextDecoder().decode(data) }, title: row.name };
}

/** แท็กสั้นของไฟล์แนบ (เก็บใน support_messages.attachment · ไม่มีเนื้อไฟล์) */
export const attachmentTag = (row: Pick<MediaRow, "id" | "kind" | "name" | "mime" | "pages">) =>
  JSON.stringify({ id: row.id, kind: row.kind, name: row.name, pages: row.pages, url: row.kind === "image" || row.kind === "frame" ? mediaPath(row.id, row.mime) : null });

/** บันทึกค่าใช้จ่ายของคำถามที่มีไฟล์ (รายงานค่าต่อรูป/ต่อหน้า) */
export async function recordMediaCost(db: D1Database, month: string, row: Pick<MediaRow, "kind" | "pages">, micro: number) {
  const [c, m, n] = { image: ["images", "image_micro", 1], frame: ["frames", "frame_micro", 1], pdf: ["pdf_pages", "pdf_micro", row.pages ?? 1], text: ["text_files", "text_micro", 1] }[row.kind] as [string, string, number];
  await db.prepare(`UPDATE ai_admin_usage_monthly SET ${c} = ${c} + ?, ${m} = ${m} + ? WHERE month = ?`).bind(n, micro, month).run();
}

// ───────── วิดีโอคอลกับผู้ช่วย: นับนาที/คน/วัน (ไม่บันทึกอะไรนอกจากจำนวนวินาที) ─────────
export const TICK_MAX_SECONDS = 30;
export async function callStart(ctx: Ctx) {
  const st = await mediaStatus(ctx);
  if (st.callSecondsLeft <= 0) throw new AppError("call_daily_limit", 429);
  return { secondsLeft: st.callSecondsLeft, cameraToAi: st.cameraToAi, framesLeft: st.left.frame };
}
export async function callTick(ctx: Ctx, secRaw: number) {
  const uid = await requireActive(ctx);
  const sec = Math.max(0, Math.min(TICK_MAX_SECONDS, Math.round(Number(secRaw) || 0)));
  const day = dayKey(ctx.now());
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO ai_admin_user_daily (day, user_id, count, call_seconds) VALUES (?, ?, 0, ?) ON CONFLICT (day, user_id) DO UPDATE SET call_seconds = call_seconds + excluded.call_seconds").bind(day, uid, sec),
    ctx.db
      .prepare("INSERT INTO ai_admin_usage_monthly (month, call_seconds) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET call_seconds = call_seconds + excluded.call_seconds")
      .bind(day.slice(0, 7), sec),
  ]);
  const left = Math.max(0, mediaConfig(ctx.env).callMinutesDaily * 60 - (await dailyRow(ctx, uid)).call_seconds);
  return { secondsLeft: left, ended: left <= 0 };
}

/** cron: ลบไฟล์เกินระยะเก็บแชท (ชิ้นข้อมูลลบตาม) */
export async function cleanupMedia(db: D1Database, cutoff: number) {
  await db.batch([
    db.prepare("DELETE FROM ai_media_chunks WHERE media_id IN (SELECT id FROM ai_media WHERE created_at < ?)").bind(cutoff),
    db.prepare("DELETE FROM ai_media WHERE created_at < ?").bind(cutoff),
  ]);
}
