/**
 * เพดานสร้างบัญชีใหม่ต่อ IP ต่อวัน (#esport-signup-cap · Kelvin 1 ธ.ค. 2569) — ฟรี ไม่ใช้บริการภายนอก
 * - นับเฉพาะการ "สร้างบัญชีใหม่" ทุกช่องทาง (Google/Discord OAuth, ลิงก์อีเมล) · ล็อกอินบัญชีเดิมไม่นับ/ไม่ถูกกั้น
 * - เก็บ sha256 ของ IP + เวลาเท่านั้น (ไม่ผูกบัญชี) · ลบเองหลัง 2 วัน
 * - ค่าเริ่มต้น 10/วัน (`SIGNUP_PER_IP_DAY`) — เผื่อ CGNAT ที่หลายคนใช้ IP เดียวกัน · ไม่รู้ IP (งานเบื้องหลัง/test) = ไม่นับ
 */
import { sha256 } from "../auth/crypto";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { first, run } from "../db";
import { AppError } from "../errors";

const DAY = 24 * 3600_000;

export function signupLimit(env: Pick<Env, "SIGNUP_PER_IP_DAY">): number {
  const n = Number(env.SIGNUP_PER_IP_DAY ?? "10");
  return Number.isInteger(n) && n > 0 ? n : 10;
}

export async function assertSignupAllowed(ctx: Ctx): Promise<void> {
  if (!ctx.ip) return;
  const hash = await sha256(`signup:${ctx.ip}`);
  const n = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM signup_ips WHERE ip_hash = ? AND created_at > ?", hash, ctx.now() - DAY);
  if ((n?.n ?? 0) >= signupLimit(ctx.env)) throw new AppError("signup_ip_limit", 429);
  await run(ctx.db, "INSERT INTO signup_ips (ip_hash, created_at) VALUES (?, ?)", hash, ctx.now());
}

/** cron: ลบเกิน 2 วัน */
export async function cleanupSignupIps(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM signup_ips WHERE created_at < ?", ctx.now() - 2 * DAY);
}
