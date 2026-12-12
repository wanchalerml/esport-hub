/**
 * สถิติสมัครต่อ IP (#esport-signup-cap 1 ธ.ค. → #remove-signup-cap Kelvin 23:54 10 ธ.ค. 2569: ถอดเพดาน)
 * - ไม่บล็อกแล้ว: ผู้ใช้จริงเน็ตมือถือลาว (CGNAT) หลายคนใช้ IP เดียวกัน
 * - เก็บไว้ดูอย่างเดียว: sha256 ของ IP + เวลา (ไม่ผูกบัญชี) · ลบเองหลัง 2 วัน · ไม่รู้ IP (งานเบื้องหลัง/test) = ไม่นับ
 * - กันสแปมอื่นคงเดิม: ยืนยัน Google/อีเมล · rate limit ส่งข้อความ
 * - #admin-user-list-plus ②: IP เดียวสมัคร > SIGNUP_ALERT_PER_HOUR (20) ใน 1 ชม. → push แอดมิน (sendAlert ของ #89)
 *   1 ครั้ง/IP/ชม. · ไม่มี IP เต็ม: hash 8 ตัว + จำนวน + ลิงก์รายการบัญชีกรองตาม hash · ส่งไม่ได้ = ข้าม ไม่กระทบการสมัคร
 */
import { sha256 } from "../auth/crypto";
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import type { Env } from "../env";
import { sendAlert } from "../services/push";
import { u as th } from "@/i18n/locales/th";

const DAY = 24 * 3600_000;
const HOUR = 3600_000;

export function signupAlertLimit(env: Pick<Env, "SIGNUP_ALERT_PER_HOUR">): number {
  const n = Number(env.SIGNUP_ALERT_PER_HOUR ?? "20");
  return Number.isInteger(n) && n > 0 ? n : 20;
}

/** บันทึกการสมัครบัญชีใหม่ (สถิติ) — ไม่ throw ไม่กั้น */
export async function recordSignup(ctx: Ctx): Promise<void> {
  if (!ctx.ip) return;
  const hash = await sha256(`signup:${ctx.ip}`);
  const now = ctx.now();
  await run(ctx.db, "INSERT INTO signup_ips (ip_hash, created_at) VALUES (?, ?)", hash, now);
  await alertIfBurst(ctx, hash, now);
}

/** ② นับ 1 ชม.ล่าสุด · เกินเพดาน → จองแถว signup_alerts (กันซ้ำ) แล้วส่ง push · คืน true เมื่อส่ง */
export async function alertIfBurst(ctx: Ctx, hash: string, now: number, f: typeof fetch = fetch): Promise<boolean> {
  const n = (await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM signup_ips WHERE ip_hash = ? AND created_at > ?", hash, now - HOUR))?.n ?? 0;
  if (n <= signupAlertLimit(ctx.env)) return false;
  const claimed = await first<{ hour: number }>(
    ctx.db,
    "INSERT INTO signup_alerts (ip_hash, hour, count, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING hour",
    hash,
    Math.floor(now / HOUR),
    n,
    now,
  );
  if (!claimed) return false;
  const ip8 = hash.slice(0, 8);
  const t = th.adminUsers;
  try {
    await sendAlert(
      ctx.env,
      { title: t.alertTitle, body: t.alertBody.replace("{ip}", ip8).replace("{n}", String(n)), url: `/admin/users?ip=${ip8}`, tag: `signup-burst:${ip8}` },
      f,
      now,
    );
  } catch {
    // ไม่มี VAPID/ส่งไม่ได้ = ข้าม (แจ้งอย่างเดียว)
  }
  return true;
}

/** cron: ลบเกิน 2 วัน */
export async function cleanupSignupIps(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM signup_ips WHERE created_at < ?", ctx.now() - 2 * DAY);
  await run(ctx.db, "DELETE FROM signup_alerts WHERE created_at < ?", ctx.now() - 2 * DAY);
}
