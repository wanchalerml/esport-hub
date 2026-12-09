import {
  ageGroupOf,
  requireActive,
  requireServerAdmin,
  requireServerMember,
  requireServerOwner,
  requireUser,
  serverRole,
  type ServerRole,
} from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, stmt, uuid } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { disconnectFromRooms } from "./rooms";
import { rememberAuthorsOf, rememberServerRooms } from "./room-history";
import { assertDailyLimit } from "../safety/limits";
import { avatarSql } from "./avatar-url";

export interface ServerRow {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  country_zone: string;
  is_discoverable: number;
  member_count: number;
  created_at: number;
  game_id: string | null;
  template: string | null;
  profanity_filter: number;
}

const SERVER_COLS = "s.id, s.owner_id, s.name, s.description, s.icon_url, s.country_zone, s.is_discoverable, s.member_count, s.created_at, s.game_id, s.template, s.profanity_filter";
const CHANNEL_NAME_RE = /^[^\s]{1,32}$/;

/** แม่แบบเซิร์ฟเวอร์ (#esport-p3): กิลด์ Lumivara = ประกาศ (เฉพาะแอดมิน) / แชท / หาปาร์ตี้ / ห้องเสียง · ผูกเกม Lumivara */
export const TEMPLATES = {
  lumivara_guild: {
    game_id: "g-lumivara",
    channels: [
      { name: "ประกาศ", topic: "ประกาศจากหัวกิลด์", post_policy: "admins" },
      { name: "แชท", topic: null, post_policy: "all" },
      { name: "หาปาร์ตี้", topic: "หาเพื่อนลงดันเจี้ยน/บอส", post_policy: "all" },
      { name: "ห้องเสียง", topic: "กด 🔊 เพื่อคุยเสียง", post_policy: "all" },
    ],
  },
} as const;
export type TemplateKey = keyof typeof TEMPLATES;

async function assertGame(ctx: Ctx, gameId: string | null | undefined) {
  if (gameId && !(await first(ctx.db, "SELECT 1 AS x FROM games WHERE id = ?", gameId))) throw invalid("invalid_game");
}

/** ถูกแบนจากเซิร์ฟเวอร์ → เข้าใหม่ไม่ได้ทุกทาง (ลิงก์เชิญ/ลิงก์กิลด์/Discover/เข้ากลุ่มเกม) */
export async function assertNotBanned(ctx: Ctx, serverId: string, userId: string) {
  if (await first(ctx.db, "SELECT 1 AS x FROM server_bans WHERE server_id = ? AND user_id = ?", serverId, userId)) throw forbidden("banned");
}

/** นับคนเข้ากลุ่มของเกม (1 แถว/การเข้า) */
async function countJoin(ctx: Ctx, serverId: string) {
  await run(
    ctx.db,
    `INSERT INTO game_activity_daily (day, zone, game_id, joins)
     SELECT ?, country_zone, game_id, 1 FROM servers WHERE id = ? AND game_id IS NOT NULL
     ON CONFLICT (day, zone, game_id) DO UPDATE SET joins = joins + 1`,
    new Date(ctx.now()).toISOString().slice(0, 10),
    serverId,
  );
}

export async function createServer(
  ctx: Ctx,
  input: { name: string; country_zone: string; description?: string | null; is_discoverable?: boolean; game_id?: string | null; template?: TemplateKey },
): Promise<string> {
  const uid = await requireActive(ctx);
  await assertDailyLimit(ctx, uid, "servers");
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw invalid("invalid_name");
  if (input.description && input.description.length > 500) throw invalid("invalid_description");
  if (!(await first(ctx.db, "SELECT 1 AS x FROM country_zones WHERE code = ?", input.country_zone))) {
    throw invalid("invalid_zone");
  }
  const tpl = input.template ? TEMPLATES[input.template] : null;
  if (input.template && !tpl) throw invalid("invalid_template");
  const gameId = tpl?.game_id ?? input.game_id ?? null;
  await assertGame(ctx, gameId);
  const id = uuid();
  const now = ctx.now();
  const channels = tpl
    ? tpl.channels.map((c, i) =>
        stmt(ctx.db, "INSERT INTO channels (id, server_id, name, topic, post_policy, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", uuid(), id, c.name, c.topic, c.post_policy, i, now),
      )
    : [stmt(ctx.db, "INSERT INTO channels (id, server_id, name, position, created_at) VALUES (?, ?, 'general', 0, ?)", uuid(), id, now)];
  await ctx.db.batch([
    stmt(
      ctx.db,
      `INSERT INTO servers (id, owner_id, name, description, country_zone, is_discoverable, created_at, game_id, template)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      uid,
      name,
      input.description ?? null,
      input.country_zone,
      input.is_discoverable ? 1 : 0,
      now,
      gameId,
      input.template ?? null,
    ),
    stmt(
      ctx.db,
      `INSERT INTO roles (id, server_id, key, name, position, created_at) VALUES
       (?, ?, 'owner', 'Owner', 0, ?), (?, ?, 'admin', 'Admin', 1, ?), (?, ?, 'member', 'Member', 2, ?)`,
      uuid(), id, now, uuid(), id, now, uuid(), id, now,
    ),
    stmt(ctx.db, "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)", id, uid, now),
    ...channels,
  ]);
  return id;
}

/** สมาชิกเห็นทุกอย่าง · คนนอกเห็นเฉพาะเซิร์ฟเวอร์ discoverable · ไม่ใช่ทั้งคู่ = not_found (ไม่บอกว่ามีอยู่) */
export async function getServer(ctx: Ctx, serverId: string): Promise<ServerRow & { my_role: ServerRole | null }> {
  const uid = requireUser(ctx);
  const s = await first<ServerRow>(ctx.db, `SELECT ${SERVER_COLS} FROM servers s WHERE s.id = ?`, serverId);
  const role = await serverRole(ctx.db, serverId, uid);
  if (!s || (!role && s.is_discoverable !== 1)) throw notFound();
  return { ...s, my_role: role };
}

export async function listMyServers(ctx: Ctx) {
  const uid = requireUser(ctx);
  return all<ServerRow & { my_role: ServerRole }>(
    ctx.db,
    `SELECT ${SERVER_COLS}, m.role AS my_role FROM servers s JOIN members m ON m.server_id = s.id AND m.user_id = ?
     ORDER BY m.joined_at`,
    uid,
  );
}

/** หน้า Discover: กรองตามโซน (ไม่ส่ง zone = ทุกโซน) */
export async function discoverServers(ctx: Ctx, zone?: string | null, limit = 50) {
  requireUser(ctx);
  const lim = Math.min(Math.max(limit, 1), 100);
  return zone
    ? all<ServerRow>(
        ctx.db,
        `SELECT ${SERVER_COLS} FROM servers s WHERE s.is_discoverable = 1 AND s.country_zone = ?
         ORDER BY s.member_count DESC, s.created_at DESC LIMIT ?`,
        zone,
        lim,
      )
    : all<ServerRow>(
        ctx.db,
        `SELECT ${SERVER_COLS} FROM servers s WHERE s.is_discoverable = 1
         ORDER BY s.member_count DESC, s.created_at DESC LIMIT ?`,
        lim,
      );
}

export async function updateServer(
  ctx: Ctx,
  serverId: string,
  patch: { name?: string; description?: string | null; icon_url?: string | null; country_zone?: string; is_discoverable?: boolean; game_id?: string | null },
) {
  await requireServerAdmin(ctx, serverId);
  const s = await getServer(ctx, serverId);
  if (patch.name !== undefined && (patch.name.trim().length < 2 || patch.name.trim().length > 60)) throw invalid("invalid_name");
  if (patch.country_zone && !(await first(ctx.db, "SELECT 1 AS x FROM country_zones WHERE code = ?", patch.country_zone))) {
    throw invalid("invalid_zone");
  }
  if (patch.game_id !== undefined) await assertGame(ctx, patch.game_id);
  await run(
    ctx.db,
    "UPDATE servers SET name = ?, description = ?, icon_url = ?, country_zone = ?, is_discoverable = ?, game_id = ? WHERE id = ?",
    patch.name?.trim() ?? s.name,
    patch.description === undefined ? s.description : patch.description,
    patch.icon_url === undefined ? s.icon_url : patch.icon_url,
    patch.country_zone ?? s.country_zone,
    patch.is_discoverable === undefined ? s.is_discoverable : patch.is_discoverable ? 1 : 0,
    patch.game_id === undefined ? s.game_id : patch.game_id,
    serverId,
  );
}

export async function deleteServer(ctx: Ctx, serverId: string) {
  await requireServerOwner(ctx, serverId);
  const rooms = await channelRooms(ctx, serverId);
  await rememberAuthorsOf(ctx, rooms);
  await run(ctx.db, "DELETE FROM servers WHERE id = ?", serverId);
  await disconnectFromRooms(ctx, rooms, null);
}

// ───────── สมาชิก / ลิงก์เชิญ ─────────

/** เข้าด้วยลิงก์เชิญ: UPDATE แบบมีเงื่อนไขคำสั่งเดียว (D1 เขียนทีละคำสั่ง) กันใช้เกิน max_uses */
export async function joinServer(ctx: Ctx, code: string): Promise<string> {
  const uid = await requireActive(ctx);
  const now = ctx.now();
  const inv = await first<{ server_id: string }>(ctx.db, "SELECT server_id FROM invites WHERE code = ?", code);
  if (inv && (await serverRole(ctx.db, inv.server_id, uid))) return inv.server_id;
  if (inv) await assertNotBanned(ctx, inv.server_id, uid);
  const used = await first<{ server_id: string }>(
    ctx.db,
    `UPDATE invites SET uses = uses + 1
     WHERE code = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
       AND (max_uses IS NULL OR uses < max_uses)
     RETURNING server_id`,
    code,
    now,
  );
  if (!used) throw invalid("invite_invalid");
  await run(
    ctx.db,
    "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING",
    used.server_id,
    uid,
    now,
  );
  await countJoin(ctx, used.server_id);
  return used.server_id;
}

export async function joinDiscoverableServer(ctx: Ctx, serverId: string): Promise<string> {
  const uid = await requireActive(ctx);
  if (!(await first(ctx.db, "SELECT 1 AS x FROM servers WHERE id = ? AND is_discoverable = 1", serverId))) {
    throw notFound("server_not_discoverable");
  }
  await assertNotBanned(ctx, serverId, uid);
  const r = await run(
    ctx.db,
    "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING",
    serverId,
    uid,
    ctx.now(),
  );
  if (r.meta.changes) await countJoin(ctx, serverId);
  return serverId;
}

export async function leaveServer(ctx: Ctx, serverId: string) {
  const uid = requireUser(ctx);
  const role = await serverRole(ctx.db, serverId, uid);
  if (!role) return;
  if (role === "owner") throw forbidden("owner_cannot_leave");
  await ctx.db.batch([rememberServerRooms(ctx, serverId, uid), stmt(ctx.db, "DELETE FROM members WHERE server_id = ? AND user_id = ?", serverId, uid), unpinServer(ctx, serverId, uid)]);
  await disconnectFromRooms(ctx, await channelRooms(ctx, serverId), uid);
}

/** #chat-pin: ออก/ถูกเตะจากเซิร์ฟเวอร์ = หมุดห้องของเซิร์ฟเวอร์นั้นหาย */
function unpinServer(ctx: Ctx, serverId: string, userId: string) {
  return stmt(ctx.db, "DELETE FROM chat_pins WHERE user_id = ? AND room IN (SELECT 'channel:' || id FROM channels WHERE server_id = ?)", userId, serverId);
}

/** owner ตั้ง admin/member ได้ (ยกเว้นตัวเอง/owner) */
export async function setMemberRole(ctx: Ctx, serverId: string, userId: string, role: "admin" | "member") {
  await requireServerOwner(ctx, serverId);
  if ((role !== "admin" && role !== "member") || userId === ctx.userId) throw invalid("invalid_role_change");
  await run(ctx.db, "UPDATE members SET role = ? WHERE server_id = ? AND user_id = ? AND role <> 'owner'", role, serverId, userId);
  await run(ctx.db, "INSERT INTO mod_log (id, server_id, actor_id, action, target_user, reason, created_at) VALUES (?, ?, ?, 'role', ?, ?, ?)", uuid(), serverId, ctx.userId, userId, role, ctx.now());
}

/** owner เตะได้ทุกคนยกเว้น owner · admin เตะได้เฉพาะ member */
export async function kickMember(ctx: Ctx, serverId: string, userId: string) {
  const mine = await requireServerMember(ctx, serverId);
  const theirs = await serverRole(ctx.db, serverId, userId);
  if (!theirs) return;
  const ok = (mine === "owner" && theirs !== "owner") || (mine === "admin" && theirs === "member");
  if (!ok) throw forbidden();
  await ctx.db.batch([rememberServerRooms(ctx, serverId, userId), stmt(ctx.db, "DELETE FROM members WHERE server_id = ? AND user_id = ?", serverId, userId), unpinServer(ctx, serverId, userId)]);
  await run(ctx.db, "INSERT INTO mod_log (id, server_id, actor_id, action, target_user, created_at) VALUES (?, ?, ?, 'kick', ?, ?)", uuid(), serverId, ctx.userId, userId, ctx.now());
  await disconnectFromRooms(ctx, await channelRooms(ctx, serverId), userId);
}

export async function listMembers(ctx: Ctx, serverId: string) {
  await requireServerMember(ctx, serverId);
  return all<{ user_id: string; role: ServerRole; nickname: string | null; username: string | null; display_name: string | null; avatar_url: string | null }>(
    ctx.db,
    `SELECT m.user_id, m.role, m.nickname, p.username, p.display_name, ${avatarSql()} AS avatar_url
     FROM members m JOIN profiles p ON p.id = m.user_id
     WHERE m.server_id = ? AND p.parental_consent <> 'required' AND p.suspended_at IS NULL ORDER BY m.joined_at`,
    serverId,
  );
}

export async function setMyNickname(ctx: Ctx, serverId: string, nickname: string | null) {
  const uid = requireUser(ctx);
  await requireServerMember(ctx, serverId);
  if (nickname !== null && (nickname.length < 1 || nickname.length > 32)) throw invalid("invalid_nickname");
  await run(ctx.db, "UPDATE members SET nickname = ? WHERE server_id = ? AND user_id = ?", nickname, serverId, uid);
}

export async function createInvite(ctx: Ctx, serverId: string, opts: { max_uses?: number | null; expires_in_hours?: number | null } = {}) {
  const uid = requireUser(ctx);
  await requireServerAdmin(ctx, serverId);
  await assertDailyLimit(ctx, uid, "invites");
  if (opts.max_uses != null && (!Number.isInteger(opts.max_uses) || opts.max_uses < 1)) throw invalid("invalid_max_uses");
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const code = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = ctx.now();
  const expires = opts.expires_in_hours ? now + opts.expires_in_hours * 3600_000 : null;
  await run(
    ctx.db,
    "INSERT INTO invites (code, server_id, created_by, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    code,
    serverId,
    uid,
    opts.max_uses ?? null,
    expires,
    now,
  );
  return code;
}

export async function listInvites(ctx: Ctx, serverId: string) {
  await requireServerAdmin(ctx, serverId);
  return all(ctx.db, "SELECT code, max_uses, uses, expires_at, revoked_at, created_at FROM invites WHERE server_id = ? ORDER BY created_at DESC", serverId);
}

export async function revokeInvite(ctx: Ctx, code: string) {
  const inv = await first<{ server_id: string }>(ctx.db, "SELECT server_id FROM invites WHERE code = ?", code);
  if (!inv) throw notFound();
  await requireServerAdmin(ctx, inv.server_id);
  await run(ctx.db, "UPDATE invites SET revoked_at = ? WHERE code = ? AND revoked_at IS NULL", ctx.now(), code);
}

// ───────── บทบาท ─────────

export async function listRoles(ctx: Ctx, serverId: string) {
  await requireServerMember(ctx, serverId);
  return all<{ id: string; key: ServerRole; name: string; color: string | null; position: number }>(
    ctx.db,
    "SELECT id, key, name, color, position FROM roles WHERE server_id = ? ORDER BY position",
    serverId,
  );
}

export async function updateRole(ctx: Ctx, serverId: string, key: ServerRole, patch: { name?: string; color?: string | null }) {
  await requireServerOwner(ctx, serverId);
  if (patch.name !== undefined && (patch.name.length < 1 || patch.name.length > 32)) throw invalid("invalid_name");
  if (patch.color && !/^#[0-9a-fA-F]{6}$/.test(patch.color)) throw invalid("invalid_color");
  await run(
    ctx.db,
    "UPDATE roles SET name = coalesce(?, name), color = CASE WHEN ? THEN ? ELSE color END WHERE server_id = ? AND key = ?",
    patch.name ?? null,
    patch.color !== undefined ? 1 : 0,
    patch.color ?? null,
    serverId,
    key,
  );
}

// ───────── ห้องย่อย ─────────

export async function listChannels(ctx: Ctx, serverId: string) {
  const uid = requireUser(ctx);
  await requireServerMember(ctx, serverId);
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  const adult = ageGroupOf(me?.birth_date ?? null, ctx.now()) === "adult";
  const rows = await all<{ id: string; name: string; topic: string | null; position: number; post_policy: string; nsfw: number; allow_files: number; last_message_at: number | null; last_read_at: number | null }>(
    ctx.db,
    `SELECT c.id, c.name, c.topic, c.position, c.post_policy, c.nsfw, c.allow_files, c.last_message_at, r.last_read_at
     FROM channels c LEFT JOIN read_states r ON r.user_id = ? AND r.room = 'channel:' || c.id
     WHERE c.server_id = ? ORDER BY c.position, c.created_at`,
    uid,
    serverId,
  );
  // ห้อง 18+: วัยรุ่นมองไม่เห็นเลย
  return adult ? rows : rows.filter((c) => c.nsfw !== 1);
}

/** #arena-age-jit-ก: จำนวนห้อง 18+ ที่ซ่อนอยู่เพราะยังไม่มีวันเกิด (วัยรุ่นที่รู้อายุแล้ว = 0 · ไม่บอกว่ามี) → หน้าเซิร์ฟเวอร์แสดงปุ่มยืนยันอายุ */
export async function ageLockedChannels(ctx: Ctx, serverId: string): Promise<number> {
  const uid = requireUser(ctx);
  await requireServerMember(ctx, serverId);
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  if (me?.birth_date) return 0;
  const r = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM channels WHERE server_id = ? AND nsfw = 1", serverId);
  return r?.n ?? 0;
}

export async function createChannel(ctx: Ctx, serverId: string, input: { name: string; topic?: string | null }) {
  await requireServerAdmin(ctx, serverId);
  if (!CHANNEL_NAME_RE.test(input.name)) throw invalid("invalid_channel_name");
  if (input.topic && input.topic.length > 300) throw invalid("invalid_topic");
  const id = uuid();
  const pos = await first<{ p: number }>(ctx.db, "SELECT coalesce(max(position), -1) + 1 AS p FROM channels WHERE server_id = ?", serverId);
  await run(
    ctx.db,
    "INSERT INTO channels (id, server_id, name, topic, position, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    serverId,
    input.name,
    input.topic ?? null,
    pos?.p ?? 0,
    ctx.now(),
  );
  return id;
}

async function channelServer(ctx: Ctx, channelId: string) {
  const c = await first<{ server_id: string }>(ctx.db, "SELECT server_id FROM channels WHERE id = ?", channelId);
  if (!c) throw notFound();
  return c.server_id;
}

export async function updateChannel(ctx: Ctx, channelId: string, patch: { name?: string; topic?: string | null; position?: number; nsfw?: boolean; allow_files?: boolean }) {
  await requireServerAdmin(ctx, await channelServer(ctx, channelId));
  if (patch.name !== undefined && !CHANNEL_NAME_RE.test(patch.name)) throw invalid("invalid_channel_name");
  await run(
    ctx.db,
    `UPDATE channels SET name = coalesce(?, name), topic = CASE WHEN ? THEN ? ELSE topic END,
       position = coalesce(?, position), nsfw = coalesce(?, nsfw), allow_files = coalesce(?, allow_files) WHERE id = ?`,
    patch.name ?? null,
    patch.topic !== undefined ? 1 : 0,
    patch.topic ?? null,
    patch.position ?? null,
    patch.nsfw === undefined ? null : patch.nsfw ? 1 : 0,
    patch.allow_files === undefined ? null : patch.allow_files ? 1 : 0, // #esport-files
    channelId,
  );
  if (patch.nsfw !== undefined) {
    const sid = await channelServer(ctx, channelId);
    await run(
      ctx.db,
      "INSERT INTO mod_log (id, server_id, actor_id, action, target_ref, reason, created_at) VALUES (?, ?, ?, 'nsfw', ?, ?, ?)",
      uuid(), sid, ctx.userId, `channel:${channelId}`, patch.nsfw ? "on" : "off", ctx.now(),
    );
    // เปิด 18+ → ตัดทุก socket ให้ต่อใหม่ (ตรวจอายุใหม่) — วัยรุ่นจะเข้าไม่ได้
    if (patch.nsfw) await disconnectFromRooms(ctx, [`channel:${channelId}`], null);
  }
}

export async function deleteChannel(ctx: Ctx, channelId: string) {
  await requireServerAdmin(ctx, await channelServer(ctx, channelId));
  await rememberAuthorsOf(ctx, [`channel:${channelId}`]);
  await run(ctx.db, "DELETE FROM channels WHERE id = ?", channelId);
  await disconnectFromRooms(ctx, [`channel:${channelId}`], null);
}

/** เพิ่มสมาชิกตรง (ใช้กับลิงก์กิลด์ที่ตรวจ HMAC แล้วเท่านั้น) */
export async function addMemberVerified(ctx: Ctx, serverId: string): Promise<void> {
  const uid = await requireActive(ctx);
  await assertNotBanned(ctx, serverId, uid);
  const r = await run(
    ctx.db,
    "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING",
    serverId,
    uid,
    ctx.now(),
  );
  if (r.meta.changes) await countJoin(ctx, serverId);
}

/** room ของทุกห้องในเซิร์ฟเวอร์ (internal: ไม่ตรวจสิทธิ์ ใช้หลังตรวจแล้วเท่านั้น) */
async function channelRooms(ctx: Ctx, serverId: string): Promise<string[]> {
  const rows = await all<{ id: string }>(ctx.db, "SELECT id FROM channels WHERE server_id = ?", serverId);
  return rows.map((r) => `channel:${r.id}`);
}
