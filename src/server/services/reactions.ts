/**
 * ใครกดอีโมจิอะไร (#msg-react · issue #207 PR 1) — อ่านจาก DO ของห้อง (ตรวจสิทธิ์ห้องทุกครั้ง · ตัดคนที่บล็อกกันแล้ว) + ชื่อ/รูปจากโปรไฟล์
 * การกด/เอาออกทำผ่าน WebSocket ของห้อง (ChatRoom.react)
 */
import { requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { all } from "../db";
import { avatarSql } from "./avatar-url";
import type { PersonLite } from "./directory";

export interface ReactionBy extends PersonLite {
  emoji: string;
}

export async function whoReacted(ctx: Ctx, room: string, messageId: string): Promise<ReactionBy[]> {
  const a = await requireRoom(ctx, room);
  const rows = await ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(a.room)).reactionsOf(a.room, ctx.userId!, messageId);
  if (!rows.length) return [];
  const serverId = a.kind === "channel" ? a.serverId : null;
  const people = await all<PersonLite>(
    ctx.db,
    `SELECT p.id, p.username, coalesce(m.nickname, p.display_name) AS display_name, ${avatarSql()} AS avatar_url
     FROM profiles p LEFT JOIN members m ON m.user_id = p.id AND m.server_id = ?2
     WHERE p.id IN (SELECT value FROM json_each(?1))`,
    JSON.stringify(rows.map((r) => r.user_id)),
    serverId,
  );
  const by = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...(by.get(r.user_id) ?? { id: r.user_id, username: null, display_name: null, avatar_url: null }), emoji: r.emoji }));
}
