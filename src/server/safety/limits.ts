/**
 * กันสแปม (#esport-safety ข้อ 8): จำกัดการสร้างต่อวัน · บัญชีใหม่ (< 24 ชม.) จำกัดมากกว่า
 * นับจากตารางเดิม (ไม่เขียน D1 เพิ่ม) · ข้อความต่อ 10 วิ อยู่ใน Durable Object
 */
import type { Ctx } from "../ctx";
import { first } from "../db";
import { AppError } from "../errors";

export const DAILY_LIMITS = {
  servers: { normal: 3, fresh: 1, sql: "SELECT count(*) AS n FROM servers WHERE owner_id = ? AND created_at > ?" },
  invites: { normal: 20, fresh: 3, sql: "SELECT count(*) AS n FROM invites WHERE created_by = ? AND created_at > ?" },
  lfg: { normal: 10, fresh: 2, sql: "SELECT count(*) AS n FROM lfg_posts WHERE author_id = ? AND created_at > ?" },
  friend_requests: { normal: 20, fresh: 5, sql: "SELECT count(*) AS n FROM friend_requests WHERE from_id = ? AND created_at > ?" },
  group_dms: { normal: 10, fresh: 2, sql: "SELECT count(*) AS n FROM dm_threads WHERE created_by = ? AND is_group = 1 AND created_at > ?" },
  feedback: { normal: 10, fresh: 3, sql: "SELECT count(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?" },
} as const;
export const NEW_ACCOUNT_MS = 24 * 3600_000;

export async function isNewAccount(ctx: Ctx, uid: string): Promise<boolean> {
  const u = await first<{ created_at: number }>(ctx.db, "SELECT created_at FROM users WHERE id = ?", uid);
  return !u || ctx.now() - u.created_at < NEW_ACCOUNT_MS;
}

export async function assertDailyLimit(ctx: Ctx, uid: string, kind: keyof typeof DAILY_LIMITS) {
  const l = DAILY_LIMITS[kind];
  const max = (await isNewAccount(ctx, uid)) ? l.fresh : l.normal;
  const n = await first<{ n: number }>(ctx.db, l.sql, uid, ctx.now() - 24 * 3600_000);
  if ((n?.n ?? 0) >= max) throw new AppError("daily_limit", 429);
}
