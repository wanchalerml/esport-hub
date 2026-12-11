/**
 * รายการแชทแบบ WhatsApp (#esport-friends): DM + กลุ่ม DM + ห้องเซิร์ฟเวอร์ที่ติดตาม เรียงตามข้อความล่าสุด
 * ห้องเซิร์ฟเวอร์ = ห้องแรกของทุกเซิร์ฟเวอร์ที่เป็นสมาชิก (ค่าเริ่มต้น) + ห้องที่กดติดตามเพิ่ม · ผู้เยาว์ไม่เห็นห้อง 18+
 * ข้อความล่าสุด/เวลา มาจาก D1 (DO เขียนแบบหน่วงรวบ) — ไม่เปิด DO ทีละห้อง
 */
import { ageGroupOf, requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { invalid } from "../errors";
import { compareChats } from "@/lib/chat-sort";
import { avatarSql } from "./avatar-url";
import { presenceOf } from "./presence";

export { compareChats };

export interface ChatRow {
  room: string;
  kind: "dm" | "group" | "channel";
  title: string;
  subtitle: string | null;
  preview: string | null;
  preview_author: string | null;
  last_at: number | null;
  unread: boolean;
  /** #chat-pin: เวลาที่ปักหมุด (null = ไม่ได้ปัก) · ห้องที่ปักอยู่บนสุด เรียงปักล่าสุดก่อน */
  pinned_at: number | null;
  /** #avatar-fix: DM = รูปอีกฝ่าย (ตาม avatar_mode) · กลุ่ม/ห้องเซิร์ฟเวอร์ = null (ตัวอักษร · icon_url ยังไม่ตรวจโดเมน จึงไม่แสดง) */
  avatar_url: string | null;
  /** #avatar-fix: สีวงกลมตัวอักษร (DM = id อีกฝ่าย ให้สีตรงกับที่อื่น · กลุ่ม/ห้อง = room) */
  seed: string;
  /** #presence-status: DM 1:1 = เห็นล่าสุดของอีกฝ่าย (เฉพาะที่เห็นได้: เพื่อน · ไม่บล็อก · ทั้งสองฝั่งแสดงสถานะ) · อื่น ๆ = null */
  seen_at: number | null;
}

/** #chat-pin: ปักหมุดได้สูงสุดต่อบัญชี (รวมแชท 1:1 + กลุ่ม + ห้องเซิร์ฟเวอร์) — เกิน = error pin_limit ไม่เด้งตัวเก่าออกเอง */
export const MAX_PINS = 5;

export async function listChats(ctx: Ctx): Promise<ChatRow[]> {
  const rows = await chatRows(ctx);
  const seen = await presenceOf(ctx, rows.filter((r) => r.peer_id).map((r) => r.peer_id!));
  return rows.map((r) => ({ room: r.room, kind: r.kind, title: r.title, subtitle: r.subtitle, preview: r.preview, preview_author: r.preview_author, last_at: r.last_at, unread: r.unread, pinned_at: r.pinned_at, avatar_url: r.avatar_url, seed: r.seed, seen_at: r.peer_id ? (seen.get(r.peer_id) ?? null) : null }));
}

type InternalRow = Omit<ChatRow, "seen_at"> & { sort: number; read_at: number; peer_id: string | null };

async function chatRows(ctx: Ctx): Promise<InternalRow[]> {
  const uid = await requireActive(ctx);
  const me = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid);
  const adult = ageGroupOf(me?.birth_date ?? null, ctx.now()) === "adult";
  const dms = await all<{ id: string; is_group: number; name: string | null; last_message_at: number | null; created_at: number; last_preview: string | null; last_author: string | null; author_name: string | null; last_read_at: number | null; others: string | null; peer_avatar: string | null; peer_id: string | null }>(
    ctx.db,
    `SELECT t.id, t.is_group, t.name, t.last_message_at, t.created_at, t.last_preview, t.last_author,
            (SELECT coalesce(display_name, username) FROM profiles WHERE id = t.last_author) AS author_name, r.last_read_at,
            (SELECT group_concat(coalesce(p.display_name, p.username, '?'), ', ') FROM dm_members x JOIN profiles p ON p.id = x.user_id
              WHERE x.thread_id = t.id AND x.user_id <> ?1) AS others,
            (SELECT ${avatarSql()} FROM dm_members x JOIN profiles p ON p.id = x.user_id
              WHERE x.thread_id = t.id AND x.user_id <> ?1 LIMIT 1) AS peer_avatar,
            (SELECT x.user_id FROM dm_members x WHERE x.thread_id = t.id AND x.user_id <> ?1 LIMIT 1) AS peer_id
     FROM dm_threads t JOIN dm_members me ON me.thread_id = t.id AND me.user_id = ?1
     LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'dm:' || t.id
     ORDER BY coalesce(t.last_message_at, t.created_at) DESC LIMIT 200`,
    uid,
  );
  const chans = await all<{ id: string; name: string; server_name: string; last_message_at: number | null; created_at: number; last_preview: string | null; last_author: string | null; author_name: string | null; last_read_at: number | null}>(
    ctx.db,
    `SELECT c.id, c.name, s.name AS server_name, c.last_message_at, c.created_at, c.last_preview, c.last_author,
            (SELECT coalesce(display_name, username) FROM profiles WHERE id = c.last_author) AS author_name, r.last_read_at
     FROM channels c JOIN members m ON m.server_id = c.server_id AND m.user_id = ?1 JOIN servers s ON s.id = c.server_id
     LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'channel:' || c.id
     WHERE (?2 = 1 OR c.nsfw = 0)
       AND (EXISTS (SELECT 1 FROM room_follows f WHERE f.user_id = ?1 AND f.room = 'channel:' || c.id)
            OR EXISTS (SELECT 1 FROM chat_pins pn WHERE pn.user_id = ?1 AND pn.room = 'channel:' || c.id)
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
      pinned_at: null as number | null,
      avatar_url: d.is_group === 1 ? null : d.peer_avatar,
      seed: d.is_group === 1 || !d.peer_id ? `dm:${d.id}` : d.peer_id,
      peer_id: d.is_group === 1 ? null : d.peer_id,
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
      pinned_at: null as number | null,
      avatar_url: null,
      seed: `channel:${c.id}`,
      peer_id: null,
      sort: c.last_message_at ?? c.created_at,
      read_at: c.last_read_at ?? 0,
    })),
  ];
  // #chat-pin: หมุดของห้องที่ไม่อยู่ในรายการแล้ว (ออกกลุ่ม/ถูกเตะ/ห้อง 18+) = ล้างทิ้ง → ไม่กินโควตา 5
  const pins = await all<{ room: string; pinned_at: number }>(ctx.db, "SELECT room, pinned_at FROM chat_pins WHERE user_id = ?", uid);
  const byRoom = new Map(rows.map((r) => [r.room, r]));
  const stale = pins.filter((p) => !byRoom.has(p.room)).map((p) => p.room);
  for (const p of pins) {
    const r = byRoom.get(p.room);
    if (r) r.pinned_at = p.pinned_at;
  }
  if (stale.length) await run(ctx.db, `DELETE FROM chat_pins WHERE user_id = ? AND room IN (${stale.map(() => "?").join(",")})`, uid, ...stale);
  rows.sort(compareChats);
  return rows;
}

/** #chat-pin: ปัก/เลิกปักห้องในรายการแชท · ต้องเป็นสมาชิกห้อง (roomAccess) · เพดาน MAX_PINS นับเฉพาะหมุดที่ยังใช้ได้ */
export async function setPin(ctx: Ctx, room: string, pinned: boolean): Promise<{ pinned: boolean; count: number }> {
  const uid = await requireActive(ctx);
  if (!/^(dm|channel):/.test(room)) throw invalid("invalid_room");
  if (!pinned) {
    await run(ctx.db, "DELETE FROM chat_pins WHERE user_id = ? AND room = ?", uid, room);
  } else {
    await requireRoom(ctx, room);
    if (!(await first(ctx.db, "SELECT 1 AS x FROM chat_pins WHERE user_id = ? AND room = ?", uid, room))) {
      const valid = new Set((await chatRows(ctx)).filter((r) => r.pinned_at !== null).map((r) => r.room)); // ล้างหมุดเสียก่อนนับ
      if (valid.size >= MAX_PINS) throw invalid("pin_limit");
      await run(ctx.db, "INSERT INTO chat_pins (user_id, room, pinned_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", uid, room, ctx.now());
    }
  }
  const n = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM chat_pins WHERE user_id = ?", uid);
  return { pinned, count: n?.n ?? 0 };
}

export async function isPinned(ctx: Ctx, room: string): Promise<boolean> {
  if (!ctx.userId) return false;
  return !!(await first(ctx.db, "SELECT 1 AS x FROM chat_pins WHERE user_id = ? AND room = ?", ctx.userId, room));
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
  const rows = (await chatRows(ctx)).sort((a, b) => b.sort - a.sort); // shell: ล่าสุดก่อน (ไม่สนหมุด)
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
