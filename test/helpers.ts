import { env } from "cloudflare:test";
import { makeCtx } from "../src/server/ctx";
import { completeOnboarding, ensureProfile } from "../src/server/services/profiles";

export const ctxOf = (uid: string | null) => makeCtx(env, uid);

let n = 0;
/** สร้างผู้ใช้ทดสอบ (เขียน D1 ตรงได้เฉพาะใน test) */
export async function mkUser(opts: { birth?: string; zone?: string; admin?: boolean; onboard?: boolean; name?: string; fresh?: boolean } = {}) {
  const id = crypto.randomUUID();
  const now = Date.now();
  // บัญชีทดสอบอายุ 2 วัน (ไม่ติดข้อจำกัดบัญชีใหม่ < 24 ชม.) · ทดสอบบัญชีใหม่ใช้ opts.fresh
  const created = opts.fresh ? now : now - 2 * 24 * 3600_000;
  await env.DB.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES (?, ?, 1, ?)").bind(id, `${id}@x.test`, created).run();
  await ensureProfile(ctxOf(id), id, opts.name ?? "Player", null);
  if (opts.admin) await env.DB.prepare("INSERT INTO app_admins (user_id, created_at) VALUES (?, ?)").bind(id, now).run();
  if (opts.onboard !== false) {
    await completeOnboarding(ctxOf(id), {
      birth_date: opts.birth ?? "1995-05-05",
      country_zone: opts.zone ?? "th",
      username: `u${(++n).toString(36)}${id.slice(0, 6)}`.replace(/-/g, ""),
    });
  }
  return id;
}

/** วันเกิดที่ทำให้อายุ = years ปี ณ วันนี้ */
export function birthForAge(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** ทำให้บัญชีเก่ากว่า 24 ชม. (ใช้กับบัญชีที่สร้างผ่าน loginWithIdentity ใน test) */
export async function ageAccount(id: string) {
  await env.DB.prepare("UPDATE users SET created_at = ? WHERE id = ?").bind(Date.now() - 2 * 24 * 3600_000, id).run();
}

/** รูปจริง 1×1 — /api/upload อ่านโครงสร้างรูปเพื่อตัด EXIF (#photo-multi) ไฟล์ปลอมจึงไม่ผ่าน */
export const PNG_1PX = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0, 1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
