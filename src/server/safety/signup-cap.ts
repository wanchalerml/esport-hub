/**
 * สถิติสมัครต่อ IP (#esport-signup-cap 1 ธ.ค. → #remove-signup-cap Kelvin 23:54 10 ธ.ค. 2569: ถอดเพดาน)
 * - ไม่บล็อกแล้ว: ผู้ใช้จริงเน็ตมือถือลาว (CGNAT) หลายคนใช้ IP เดียวกัน
 * - เก็บไว้ดูอย่างเดียว: sha256 ของ IP + เวลา (ไม่ผูกบัญชี) · ลบเองหลัง 2 วัน · ไม่รู้ IP (งานเบื้องหลัง/test) = ไม่นับ
 * - กันสแปมอื่นคงเดิม: ยืนยัน Google/อีเมล · rate limit ส่งข้อความ
 */
import { sha256 } from "../auth/crypto";
import type { Ctx } from "../ctx";
import { run } from "../db";

const DAY = 24 * 3600_000;

/** บันทึกการสมัครบัญชีใหม่ (สถิติ) — ไม่ throw ไม่กั้น */
export async function recordSignup(ctx: Ctx): Promise<void> {
  if (!ctx.ip) return;
  const hash = await sha256(`signup:${ctx.ip}`);
  await run(ctx.db, "INSERT INTO signup_ips (ip_hash, created_at) VALUES (?, ?)", hash, ctx.now());
}

/** cron: ลบเกิน 2 วัน */
export async function cleanupSignupIps(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM signup_ips WHERE created_at < ?", ctx.now() - 2 * DAY);
}
