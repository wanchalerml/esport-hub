/** URL รูปโปรไฟล์ตาม avatar_mode (#chat-avatar-blank · #chat-buttons-check) — ไม่มี DB ใช้ได้ทั้ง service และ SQL */
import { withBase } from "@/lib/base-path";

/** ?v=2: URL เดิมเคยเสิร์ฟไบต์เสียพร้อม cache immutable 1 วัน → เปลี่ยน URL ให้เบราว์เซอร์/edge ดึงใหม่ (router ใช้ cache key รุ่นใหม่ด้วย) */
export const AVATAR_URL_VERSION = "2";
export const avatarPath = (token: string) => withBase(`/m/a/${token}?v=${AVATAR_URL_VERSION}`);

/**
 * คอลัมน์ SQL = รูปที่ผู้ใช้เลือกไว้ (letter → NULL · google → รูป Google · upload → /chat/m/a/<token>?v=2)
 * ใช้แทน p.avatar_url ดิบในทุก API รายชื่อ (เดิมคืนรูป Google แม้ผู้ใช้เลือกตัวอักษร/อัปโหลด)
 * #avatar-fix: 'letter' ที่ยังไม่เคยเลือกเอง (avatar_mode_set = 0) = ค่าเริ่มต้น → ใช้รูป Google ถ้ามี (ไม่มี = NULL → ตัวอักษร)
 */
export const avatarSql = (p = "p") =>
  `CASE WHEN ${p}.avatar_mode = 'google' OR (${p}.avatar_mode = 'letter' AND ${p}.avatar_mode_set = 0) THEN ${p}.avatar_url WHEN ${p}.avatar_mode = 'upload' THEN (SELECT '${withBase("/m/a/")}' || av.token || '?v=${AVATAR_URL_VERSION}' FROM avatars av WHERE av.user_id = ${p}.id) END`;

/** โหมดที่ใช้จริง (ตรงกับ avatarSql) — 'letter' ที่ไม่เคยเลือกเอง + มีรูป Google = 'google' */
export function effectiveAvatarMode(mode: string, set: number | null | undefined, google: string | null): "letter" | "google" | "upload" {
  if (mode === "upload" || mode === "google") return mode;
  return !set && google ? "google" : "letter";
}

/** URL รูปจาก Google ที่ยอมรับ (ตรง CSP img-src) — อย่างอื่น = null */
export function googlePictureUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 1000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname === "lh3.googleusercontent.com" ? u.toString() : null;
  } catch {
    return null;
  }
}
