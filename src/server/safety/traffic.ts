/**
 * ข้อมูลจราจรคอมพิวเตอร์ (พ.ร.บ.คอมพิวเตอร์ ม.26 · #esport-safety ข้อ 4)
 * - บันทึกต่อ session (ไม่ใช่ทุกคำขอ): user id, IP, user agent, เวลาเริ่ม/ล่าสุด/จบ · เขียน D1 ตอนล็อกอิน, แตะวันละครั้ง, ตอนออก
 * - แยกจากเนื้อหาข้อความ · ไม่มี FK กับ users (ต้องเก็บต่อหลังลบบัญชีจนครบกำหนด)
 * - ลบเองเมื่อเกิน TRAFFIC_RETENTION_DAYS (ค่าเริ่มต้น 90) · ส่งออกได้เฉพาะ super admin (บันทึก admin_audit)
 * - ขอบเขตจริง (ระยะเวลา/ฟิลด์) รอทนายยืนยัน
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { all, first, run, uuid } from "../db";
import { forbidden } from "../errors";
import { sha256 } from "../auth/crypto";

export function retentionDays(env: Pick<Env, "TRAFFIC_RETENTION_DAYS">): number {
  const n = Number(env.TRAFFIC_RETENTION_DAYS ?? "90");
  return Number.isFinite(n) && n >= 90 ? n : 90; // ต่ำกว่า 90 วันไม่ได้ (กฎหมายกำหนดขั้นต่ำ)
}

export async function recordSessionStart(ctx: Ctx, token: string, userId: string, req: Request) {
  await run(
    ctx.db,
    "INSERT INTO traffic_sessions (id, user_id, session_ref, ip, user_agent, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session_ref) DO NOTHING",
    uuid(),
    userId,
    await sha256(`traffic:${token}`),
    req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ?? null,
    (req.headers.get("User-Agent") ?? "").slice(0, 300) || null,
    ctx.now(),
    ctx.now(),
  );
}

export async function touchSession(db: D1Database, token: string, now: number) {
  await db.prepare("UPDATE traffic_sessions SET last_seen_at = ? WHERE session_ref = ?").bind(now, await sha256(`traffic:${token}`)).run();
}

export async function recordSessionEnd(ctx: Ctx, token: string | null) {
  if (!token) return;
  await run(ctx.db, "UPDATE traffic_sessions SET ended_at = ? WHERE session_ref = ? AND ended_at IS NULL", ctx.now(), await sha256(`traffic:${token}`));
}

/** cron: ลบเมื่อครบกำหนด */
export async function cleanupTraffic(ctx: Ctx): Promise<number> {
  const cutoff = ctx.now() - retentionDays(ctx.env) * 24 * 3600_000;
  const r = await run(ctx.db, "DELETE FROM traffic_sessions WHERE coalesce(ended_at, last_seen_at) < ?", cutoff);
  return r.meta.changes ?? 0;
}

export async function requireSuperAdmin(ctx: Ctx): Promise<string> {
  const uid = requireUser(ctx);
  const r = await first<{ is_super: number }>(ctx.db, "SELECT is_super FROM app_admins WHERE user_id = ?", uid);
  if (r?.is_super !== 1) throw forbidden("super_admin_only");
  return uid;
}

export async function audit(ctx: Ctx, action: string, detail: unknown) {
  await run(ctx.db, "INSERT INTO admin_audit (id, actor_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?)", uuid(), ctx.userId, action, JSON.stringify(detail).slice(0, 2000), ctx.now());
}

/** ส่งออกข้อมูลจราจร (super admin เท่านั้น · ตามคำขอของเจ้าหน้าที่) */
export async function exportTraffic(ctx: Ctx, q: { user_id?: string | null; from?: number | null; to?: number | null }) {
  await requireSuperAdmin(ctx);
  const from = Number(q.from) || 0;
  const to = Number(q.to) || ctx.now();
  const rows = q.user_id
    ? await all(ctx.db, "SELECT user_id, ip, user_agent, started_at, last_seen_at, ended_at FROM traffic_sessions WHERE user_id = ? AND started_at BETWEEN ? AND ? ORDER BY started_at LIMIT 5000", q.user_id, from, to)
    : await all(ctx.db, "SELECT user_id, ip, user_agent, started_at, last_seen_at, ended_at FROM traffic_sessions WHERE started_at BETWEEN ? AND ? ORDER BY started_at LIMIT 5000", from, to);
  await audit(ctx, "traffic_export", { user_id: q.user_id ?? null, from, to, rows: rows.length });
  return rows;
}

export async function isSuperAdmin(ctx: Ctx): Promise<boolean> {
  if (!ctx.userId) return false;
  return (await first<{ is_super: number }>(ctx.db, "SELECT is_super FROM app_admins WHERE user_id = ?", ctx.userId))?.is_super === 1;
}
