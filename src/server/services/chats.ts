/**
 * รายการแชทแบบ WhatsApp (#esport-friends): DM + กลุ่ม DM + ห้องเซิร์ฟเวอร์ที่ติดตาม เรียงตามข้อความล่าสุด
 * ห้องเซิร์ฟเวอร์ = ห้องแรกของทุกเซิร์ฟเวอร์ที่เป็นสมาชิก (ค่าเริ่มต้น) + ห้องที่กดติดตามเพิ่ม · ผู้เยาว์ไม่เห็นห้อง 18+
 * ข้อความล่าสุด/เวลา มาจาก D1 (DO เขียนแบบหน่วงรวบ) — ไม่เปิด DO ทีละห้อง
 */
import { ageGroupOf, requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { invalid } from "../errors";

export interface ChatRow {
  room: string;
  kind: "dm" | "group" | "channel";
  title: string;
  subtitle: string | null;
  preview: string | null;
  preview_author: string | null;
  last_at: number | null;
  unread: boolean;
}

export async function listChats(ctx: Ctx): Promise<ChatRow[]> {
  return (await chatRows(ctx)).map((r) => ({ room: r.room, kind: r.kind, title: r.title, subtitle: r.subtitle, preview: r.preview, preview_author: r.preview_author, last_at: r.last_at, unread: r.unread }));
}

type InternalRow = ChatRow & { sort: number; read_at: number };

async function chatRows(ctx: Ctx): Promise<InternalRow[]> {
  const uid = await requireActive(ctx);
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  const adult = ageGroupOf(me?.birth_date ?? null, ctx.now()) === "adult";
  const dms = await all<{ id: string; is_group: number; name: string | null; last_message_at: number | null; created_at: number; last_preview: string | null; last_author: string | null; author_name: string | null; last_read_at: number | null; others: string | null }>(
    ctx.db,
    `SELECT t.id, t.is_group, t.name, t.last_message_at, t.created_at, t.last_preview, t.last_author,
            (SELECT coalesce(display_name, username) FROM profiles WHERE id = t.last_author) AS author_name, r.last_read_at,
            (SELECT group_concat(coalesce(p.display_name, p.username, '?'), ', ') FROM dm_members x JOIN profiles p ON p.id = x.user_id
              WHERE x.thread_id = t.id AND x.user_id <> ?1) AS others
     FROM dm_threads t JOIN dm_members me ON me.thread_id = t.id AND me.user_id = ?1
     LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'dm:' || t.id
     ORDER BY coalesce(t.last_message_at, t.created_at) DESC LIMIT 200`,
    uid,
  );
  const chans = await all<{ id: string; name: string; server_name: string; last_message_at: number | null; created_at: number; last_preview: string | null; last_author: string | null; author_name: string | null; last_read_at: number | null }>(
    ctx.db,
    `SELECT c.id, c.name, s.name AS server_name, c.last_message_at, c.created_at, c.last_preview, c.last_author,
            (SELECT coalesce(display_name, username) FROM profiles WHERE id = c.last_author) AS author_name, r.last_read_at
     FROM channels c JOIN members m ON m.server_id = c.server_id AND m.user_id = ?1 JOIN servers s ON s.id = c.server_id
     LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'channel:' || c.id
     WHERE (?2 = 1 OR c.nsfw = 0)
       AND (EXISTS (SELECT 1 FROM room_follows f WHERE f.user_id = ?1 AND f.room = 'channel:' || c.id)
            OR c.position = (SELECT min(position) FROM channels c2 WHERE c2.server_id = c.server_id))
     ORDER BY coalesce(c.last_message_at, c.created_at) DESC LIMIT 200`,
    uid,
    adult ? 1 : 0,
  );
  const rows: InternalRow[] = [
    ...dms.map((d) => ({
      room: `dm:${d.id}`,
      kind: (d.is_group === 1 ? "group" : "dm") as ChatRow["kind"],
      title: d.name ?? d.others ?? "DM",
      subtitle: d.is_group === 1 ? d.others : null,
      preview: d.last_preview,
      preview_author: d.last_author === uid ? null : d.author_name,
      last_at: d.last_message_at,
      unread: !!d.last_message_at && d.last_author !== uid && d.last_message_at > (d.last_read_at ?? 0),
      sort: d.last_message_at ?? d.created_at,
      read_at: d.last_read_at ?? 0,
    })),
    ...chans.map((c) => ({
      room: `channel:${c.id}`,
      kind: "channel" as const,
      title: c.server_name,
      subtitle: `#${c.name}`,
      preview: c.last_preview,
      preview_author: c.last_author === uid ? null : c.author_name,
      last_at: c.last_message_at,
      unread: !!c.last_message_at && c.last_author !== uid && c.last_message_at > (c.last_read_at ?? 0),
      sort: c.last_message_at ?? c.created_at,
      read_at: c.last_read_at ?? 0,
    })),
  ];
  rows.sort((a, b) => b.sort - a.sort);
  return rows;
}

/** #arena-unread-api: ห้องที่นับจำนวนจริงจาก DO ได้สูงสุดต่อคำขอ (ที่เหลือนับห้องละ 1 + exact=false) · เพดานต่อห้อง */
export const SHELL_UNREAD_COUNTED = 10;
export const SHELL_UNREAD_TOP = 5;
export const SHELL_UNREAD_CAP = 99;

export interface ShellUnread {
  unread: number;
  rooms: number;
  exact: boolean;
  top: { room: string; kind: ChatRow["kind"]; title: string; unread: number; last_at: number | null }[];
}

/**
 * #arena-unread-api (สัญญา arena-superapp docs/notify-contract.md §1): จำนวนยังไม่อ่านสำหรับ shell app.aaiixz.com
 * unread = ข้อความยังไม่อ่านรวม (ไม่นับห้องที่ปิดเสียง) · rooms = จำนวนห้องที่ยังไม่อ่าน · top = 5 ห้องล่าสุด (ชื่อ + ตัวเลข ไม่มีเนื้อหา/ผู้ส่ง)
 * ห้องชุดเดียวกับรายการแชท (DM + กลุ่ม + ห้องเซิร์ฟเวอร์ที่ติดตาม · ผู้เยาว์ไม่เห็น 18+) · นับจาก DO ด้วย count(room, since)
 */
export async function shellUnread(ctx: Ctx, count: (room: string, since: number) => Promise<number>): Promise<ShellUnread> {
  const rows = await chatRows(ctx);
  const now = ctx.now();
  const muted = new Set(
    (await all<{ room: string }>(ctx.db, "SELECT room FROM chat_mutes WHERE user_id = ? AND (until IS NULL OR until > ?)", ctx.userId, now)).map((m) => m.room),
  );
  const unread = rows.filter((r) => r.unread && !muted.has(r.room));
  const counted = await Promise.all(
    unread.slice(0, SHELL_UNREAD_COUNTED).map((r) => count(r.room, r.read_at).then((n) => Math.min(SHELL_UNREAD_CAP, Math.max(1, n)), () => 1)),
  );
  const rest = unread.length - counted.length;
  return {
    unread: counted.reduce((a, b) => a + b, 0) + rest,
    rooms: unread.length,
    exact: rest === 0 && counted.every((n) => n < SHELL_UNREAD_CAP),
    top: unread.slice(0, SHELL_UNREAD_TOP).map((r, i) => ({ room: r.room, kind: r.kind, title: r.title, unread: counted[i], last_at: r.last_at })),
  };
}

/** ติดตาม/เลิกติดตามห้องเซิร์ฟเวอร์ในรายการแชท */
export async function setFollow(ctx: Ctx, room: string, follow: boolean) {
  const uid = await requireActive(ctx);
  if (!room.startsWith("channel:")) throw invalid("follow_channel_only");
  await requireRoom(ctx, room);
  if (follow) await run(ctx.db, "INSERT INTO room_follows (user_id, room, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", uid, room, ctx.now());
  else await run(ctx.db, "DELETE FROM room_follows WHERE user_id = ? AND room = ?", uid, room);
}

export async function isFollowing(ctx: Ctx, room: string): Promise<boolean> {
  if (!ctx.userId) return false;
  return !!(await first(ctx.db, "SELECT 1 AS x FROM room_follows WHERE user_id = ? AND room = ?", ctx.userId, room));
}

/** ติ๊กอ่านแล้วเปิดทั้งสองฝั่งไหม (WhatsApp: ปิดฝั่งใดฝั่งหนึ่ง = ไม่มีติ๊กอ่านแล้วทั้งคู่) — ห้องที่ไม่ใช่ DM = true */
export async function receiptsOn(db: D1Database, a: string, b: string): Promise<boolean> {
  const r = await first<{ off: number }>(db, "SELECT count(*) AS off FROM profiles WHERE id IN (?, ?) AND read_receipts = 0", a, b);
  return (r?.off ?? 0) === 0;
}

/** สถานะอ่าน/ถึงแล้วของอีกฝ่ายใน DM 1:1 (ติ๊กแบบ WhatsApp · #arena-wa-mode ข้อ 2)
 *  readAt = null ถ้าฝั่งใดปิด "แสดงว่าอ่านแล้ว" · deliveredAt = เปิดแอปล่าสุด (เห็นล่าสุด ไม่ขึ้นกับสวิตช์ออนไลน์ เหมือน WhatsApp) หรืออ่านแล้ว */
export async function peerTicks(ctx: Ctx, room: string): Promise<{ readAt: number | null; deliveredAt: number | null }> {
  const uid = await requireActive(ctx);
  if (!room.startsWith("dm:")) return { readAt: null, deliveredAt: null };
  const r = await first<{ last_read_at: number | null; seen: number | null; peer: string | null }>(
    ctx.db,
    `SELECT max(rs.last_read_at) AS last_read_at, max(p.last_seen_at) AS seen, max(m.user_id) AS peer
     FROM dm_members m JOIN profiles p ON p.id = m.user_id LEFT JOIN read_states rs ON rs.user_id = m.user_id AND rs.room = ?2
     WHERE m.thread_id = ?3 AND m.user_id <> ?1`,
    uid,
    room,
    room.slice(3),
  );
  if (!r?.peer) return { readAt: null, deliveredAt: null };
  const read = r.last_read_at ?? null;
  const delivered = Math.max(read ?? 0, r.seen ?? 0) || null;
  return { readAt: (await receiptsOn(ctx.db, uid, r.peer)) ? read : null, deliveredAt: delivered };
}

/** เดิม: เวลาอ่านของอีกฝ่าย (เคารพสวิตช์ "แสดงว่าอ่านแล้ว") */
export async function peerReadAt(ctx: Ctx, room: string): Promise<number | null> {
  return (await peerTicks(ctx, room)).readAt;
}
