/**
 * แนบไฟล์ทั่วไป (#esport-files) — ตรวจชนิดจาก magic bytes · เพดานขนาด/ต่อวัน · ห้องที่ปิดแนบไฟล์ · ผู้เยาว์รับไฟล์เฉพาะคนรู้จัก
 * ไม่มีตัวสแกนไวรัสฟรีบน Workers → ป้องกันด้วย allowlist ชนิดไฟล์ + เสิร์ฟแบบ attachment/nosniff/CSP sandbox + คำเตือนก่อนเปิด
 */
import { ageGroupOf, areFriends, sharesServer } from "../authz";
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import type { Env } from "../env";
import { AppError } from "../errors";
import { loadSafetyLists, maskProfanity } from "../safety/filter";
import { utcDay } from "../usage";
import { detectFile, extOf, safeFileName, type FileExt } from "../files/detect";

export const fileLimits = (env: Env) => ({
  maxBytes: Math.max(1, Math.min(Number(env.FILE_MAX_MB ?? 5) || 5, 25)) * 1024 * 1024,
  dailyBytes: Math.max(1, Number(env.FILE_DAILY_MB ?? 50) || 50) * 1024 * 1024,
  ttlMs: Math.max(1, Number(env.FILE_TTL_DAYS ?? 90) || 90) * 24 * 3600_000,
});
/** โควตา DO SQLite ของแพ็กเกจฟรีทั้งบัญชี */
export const FREE_DO_STORAGE_BYTES = 5 * 1024 ** 3;
/** เพดานไฟล์/รูป/เสียงรวมทั้งระบบ (#arena-wa-mode ข้อ 3) — เผื่อที่ให้ข้อความแชทใน DO · ไม่เกิน 4.5 GB เสมอ = ไม่มีทางเกินฟรี */
export const storageCapBytes = (env: Env) => Math.min(Math.max(0.1, Number(env.FILE_STORAGE_CAP_GB ?? 4) || 4), 4.5) * 1024 ** 3;

/** พื้นที่รวมยังพอไหม (ประมาณจากตัวนับ file_storage) · false = เต็ม → ปฏิเสธ storage_full */
export async function storageHasRoom(ctx: Ctx, bytes: number): Promise<boolean> {
  const r = await first<{ bytes: number }>(ctx.db, "SELECT bytes FROM file_storage WHERE id = 1");
  return (r?.bytes ?? 0) + bytes <= storageCapBytes(ctx.env);
}

/** ตรวจไฟล์ก่อนเก็บ: ชนิดจริง + ชื่อปลอดภัย (ผ่านตัวกรองคำหยาบ) */
export async function vetFile(ctx: Ctx, rawName: string, bytes: Uint8Array): Promise<{ ext: FileExt; name: string }> {
  const ext = detectFile(bytes, extOf(rawName));
  if (!ext) throw new AppError("file_type_not_allowed", 415);
  const lists = await loadSafetyLists(ctx.db);
  const name = maskProfanity(safeFileName(rawName, ext), lists.words).text;
  return { ext, name };
}

/** นับรูปที่เก็บใน DO เข้าพื้นที่รวม */
export async function countStorage(ctx: Ctx, bytes: number) {
  await run(ctx.db, "UPDATE file_storage SET bytes = bytes + ? WHERE id = 1", bytes);
}

/** ห้องเซิร์ฟเวอร์ที่เจ้าของปิดแนบไฟล์ */
export async function filesAllowedIn(db: D1Database, kind: string, id: string): Promise<boolean> {
  if (kind !== "channel") return true;
  const r = await first<{ allow_files: number }>(db, "SELECT allow_files FROM channels WHERE id = ?", id);
  return (r?.allow_files ?? 1) === 1;
}

/** เพดานต่อคน/วัน · คืน false = เกิน */
export async function reserveDaily(ctx: Ctx, uid: string, bytes: number): Promise<boolean> {
  const day = utcDay(ctx.now());
  const cur = await first<{ bytes: number }>(ctx.db, "SELECT bytes FROM file_usage_daily WHERE day = ? AND user_id = ?", day, uid);
  if ((cur?.bytes ?? 0) + bytes > fileLimits(ctx.env).dailyBytes) return false;
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO file_usage_daily (day, user_id, bytes, files) VALUES (?, ?, ?, 1) ON CONFLICT (day, user_id) DO UPDATE SET bytes = bytes + excluded.bytes, files = files + 1").bind(day, uid, bytes),
    ctx.db.prepare("UPDATE file_storage SET bytes = bytes + ?, files = files + 1 WHERE id = 1").bind(bytes),
  ]);
  return true;
}

/** ผู้เยาว์รับไฟล์ได้เฉพาะจากตัวเอง/เพื่อน/คนในเซิร์ฟเวอร์เดียวกัน (คนแปลกหน้า = ซ่อน) */
export async function mayReceiveFile(ctx: Ctx, viewer: string, author: string): Promise<boolean> {
  if (viewer === author) return true;
  const p = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", viewer);
  if (ageGroupOf(p?.birth_date ?? null, ctx.now()) === "adult") return true;
  return (await areFriends(ctx.db, viewer, author)) || (await sharesServer(ctx.db, viewer, author));
}

export async function storageReport(db: D1Database) {
  const r = await first<{ bytes: number; files: number }>(db, "SELECT bytes, files FROM file_storage WHERE id = 1");
  return { bytes: r?.bytes ?? 0, files: r?.files ?? 0, limit: FREE_DO_STORAGE_BYTES };
}

