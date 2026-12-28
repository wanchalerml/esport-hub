/**
 * กันสแปม (#esport-safety ข้อ 8): จำกัดการสร้างต่อวัน · ทุกบัญชีเพดานเดียวกัน
 * (#no-24h-limit · Kelvin 9 ธ.ค. 16:44 "เอาเงื่อนไข 24 hrs ออกทุกฟังก์ชั่น" — เดิมบัญชีใหม่ < 24 ชม. ได้น้อยกว่า)
 * นับจากตารางเดิม (ไม่เขียน D1 เพิ่ม) · ข้อความต่อ 10 วิ อยู่ใน Durable Object
 */
import type { Ctx } from "../ctx";
import { first } from "../db";
import { AppError } from "../errors";

export const DAILY_LIMITS = {
  servers: { max: 3, sql: "SELECT count(*) AS n FROM servers WHERE owner_id = ? AND created_at > ?" },
  invites: { max: 20, sql: "SELECT count(*) AS n FROM invites WHERE created_by = ? AND created_at > ?" },
  lfg: { max: 10, sql: "SELECT count(*) AS n FROM lfg_posts WHERE author_id = ? AND created_at > ?" },
  friend_requests: { max: 20, sql: "SELECT count(*) AS n FROM friend_requests WHERE from_id = ? AND created_at > ?" },
  group_dms: { max: 10, sql: "SELECT count(*) AS n FROM dm_threads WHERE created_by = ? AND is_group = 1 AND created_at > ?" },
  feedback: { max: 10, sql: "SELECT count(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?" },
  // รวมที่ลบแล้ว (ลบแล้วโพสต์ใหม่วนไม่ได้)
  posts: { max: 20, sql: "SELECT count(*) AS n FROM posts WHERE author_id = ? AND created_at > ?" },
} as const;
export async function assertDailyLimit(ctx: Ctx, uid: string, kind: keyof typeof DAILY_LIMITS) {
  const l = DAILY_LIMITS[kind];
  const n = await first<{ n: number }>(ctx.db, l.sql, uid, ctx.now() - 24 * 3600_000); // นับย้อนหลัง 1 วัน (ไม่ใช่อายุบัญชี)
  if ((n?.n ?? 0) >= l.max) throw new AppError("daily_limit", 429);
}
