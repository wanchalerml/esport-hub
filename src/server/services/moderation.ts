/**
 * แอดมินเซิร์ฟเวอร์ (#esport-safety ข้อ 2): แบน / ปิดเสียงชั่วคราว (timeout) / ลบข้อความ (ใน DO) / log การกระทำ
 * แบน = เตะออก + เข้าใหม่ไม่ได้ทุกทาง (ลิงก์เชิญ/ลิงก์กิลด์/Discover/เข้ากลุ่มเกม — assertNotBanned)
 * สิทธิ์: owner ทำกับทุกคน (ยกเว้น owner) · admin ทำกับ member เท่านั้น
 */
import { requireServerAdmin, requireServerMember, requireUser, serverRole, type ServerRole } from "../authz";
import type { Ctx } from "../ctx";
import { all, run, uuid } from "../db";
import { forbidden, invalid } from "../errors";
import { disconnectFromRooms } from "./rooms";
import { rememberServerRooms } from "./room-history";

async function canActOn(ctx: Ctx, serverId: string, target: string): Promise<ServerRole | null> {
  const mine = await requireServerAdmin(ctx, serverId);
  if (target === ctx.userId) throw invalid("cannot_target_self");
  const theirs = await serverRole(ctx.db, serverId, target);
  if (theirs === "owner" || (mine === "admin" && theirs === "admin")) throw forbidden();
  return theirs;
}

async function log(ctx: Ctx, serverId: string, action: string, target: string | null, reason?: string | null, ref?: string | null) {
  await run(
    ctx.db,
    "INSERT INTO mod_log (id, server_id, actor_id, action, target_user, target_ref, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    uuid(),
    serverId,
    ctx.userId,
    action,
    target,
    ref ?? null,
    reason ? String(reason).slice(0, 300) : null,
    ctx.now(),
  );
}

async function channelRooms(ctx: Ctx, serverId: string) {
  return (await all<{ id: string }>(ctx.db, "SELECT id FROM channels WHERE server_id = ?", serverId)).map((c) => `channel:${c.id}`);
}

export async function banMember(ctx: Ctx, serverId: string, userId: string, reason?: string | null) {
  await canActOn(ctx, serverId, userId);
  await ctx.db.batch([
    rememberServerRooms(ctx, serverId, userId),
    ctx.db
      .prepare("INSERT INTO server_bans (server_id, user_id, banned_by, reason, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(serverId, userId, ctx.userId, reason ?? null, ctx.now()),
    ctx.db.prepare("DELETE FROM members WHERE server_id = ? AND user_id = ? AND role <> 'owner'").bind(serverId, userId),
  ]);
  await log(ctx, serverId, "ban", userId, reason);
  await disconnectFromRooms(ctx, await channelRooms(ctx, serverId), userId);
}

export async function unbanMember(ctx: Ctx, serverId: string, userId: string) {
  await requireServerAdmin(ctx, serverId);
  await run(ctx.db, "DELETE FROM server_bans WHERE server_id = ? AND user_id = ?", serverId, userId);
  await log(ctx, serverId, "unban", userId);
}

/** ปิดเสียงชั่วคราว 1 นาที – 7 วัน (0 = ยกเลิก) */
export async function timeoutMember(ctx: Ctx, serverId: string, userId: string, minutes: number, reason?: string | null) {
  const theirs = await canActOn(ctx, serverId, userId);
  if (!theirs) throw invalid("not_a_member");
  const m = Math.round(Number(minutes));
  if (!Number.isFinite(m) || m < 0 || m > 7 * 24 * 60) throw invalid("invalid_duration");
  await run(ctx.db, "UPDATE members SET timeout_until = ? WHERE server_id = ? AND user_id = ?", m ? ctx.now() + m * 60_000 : null, serverId, userId);
  await log(ctx, serverId, m ? "timeout" : "untimeout", userId, reason, m ? `${m}m` : null);
}

export async function listBans(ctx: Ctx, serverId: string) {
  await requireServerAdmin(ctx, serverId);
  return all<{ user_id: string; reason: string | null; created_at: number; name: string | null }>(
    ctx.db,
    `SELECT b.user_id, b.reason, b.created_at, coalesce(p.display_name, p.username) AS name
     FROM server_bans b LEFT JOIN profiles p ON p.id = b.user_id WHERE b.server_id = ? ORDER BY b.created_at DESC`,
    serverId,
  );
}

export async function modLog(ctx: Ctx, serverId: string) {
  await requireServerAdmin(ctx, serverId);
  return all<{ id: string; action: string; actor: string | null; target: string | null; target_ref: string | null; reason: string | null; created_at: number }>(
    ctx.db,
    `SELECT l.id, l.action, coalesce(a.display_name, a.username) AS actor, coalesce(t.display_name, t.username, l.target_user) AS target,
            l.target_ref, l.reason, l.created_at
     FROM mod_log l LEFT JOIN profiles a ON a.id = l.actor_id LEFT JOIN profiles t ON t.id = l.target_user
     WHERE l.server_id = ? ORDER BY l.created_at DESC LIMIT 100`,
    serverId,
  );
}

/** เปิด/ปิดตัวกรองคำหยาบของเซิร์ฟเวอร์ (owner/admin) */
export async function setProfanityFilter(ctx: Ctx, serverId: string, on: boolean) {
  await requireServerAdmin(ctx, serverId);
  await run(ctx.db, "UPDATE servers SET profanity_filter = ? WHERE id = ?", on ? 1 : 0, serverId);
  await log(ctx, serverId, "filter", null, on ? "on" : "off");
}

export async function myModeration(ctx: Ctx, serverId: string) {
  requireUser(ctx);
  await requireServerMember(ctx, serverId);
  return all<{ timeout_until: number | null }>(ctx.db, "SELECT timeout_until FROM members WHERE server_id = ? AND user_id = ?", serverId, ctx.userId);
}
