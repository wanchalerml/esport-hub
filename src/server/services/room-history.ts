/**
 * ประวัติห้องที่ผู้ใช้เคยอยู่ (#esport-safety-fix ข้อ 1) — ใช้ตอนดาวน์โหลด/ลบข้อมูล (PDPA)
 * บันทึกตอนออกจากห้อง (เตะ/ออกเอง/แบน/ออกกลุ่ม DM) เป็นชื่อห้องจริง → ห้องถูกลบภายหลังก็ยังตามไปลบข้อความใน DO ได้
 */
import type { Ctx } from "../ctx";
import { all } from "../db";

/** statement บันทึกว่าผู้ใช้เคยอยู่ห้องทั้งหมดของเซิร์ฟเวอร์ (เรียกก่อนลบแถว members) */
export function rememberServerRooms(ctx: Ctx, serverId: string, userId: string): D1PreparedStatement {
  return ctx.db
    .prepare(
      `INSERT INTO room_history (user_id, room, left_at)
       SELECT ?1, 'channel:' || c.id, ?3 FROM channels c WHERE c.server_id = ?2 AND EXISTS (SELECT 1 FROM users WHERE id = ?1)
       ON CONFLICT (user_id, room) DO UPDATE SET left_at = excluded.left_at`,
    )
    .bind(userId, serverId, ctx.now());
}

export function rememberDmRoom(ctx: Ctx, threadId: string, userId: string): D1PreparedStatement {
  return ctx.db
    .prepare(
      `INSERT INTO room_history (user_id, room, left_at) SELECT ?1, 'dm:' || ?2, ?3 WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1)
       ON CONFLICT (user_id, room) DO UPDATE SET left_at = excluded.left_at`,
    )
    .bind(userId, threadId, ctx.now());
}

/** ห้องทั้งหมดที่ผู้ใช้อยู่ตอนนี้ + เคยอยู่ (ไม่ซ้ำ) */
export async function roomsEverOf(ctx: Ctx, userId: string): Promise<string[]> {
  const rows = await all<{ room: string }>(
    ctx.db,
    `SELECT 'channel:' || c.id AS room FROM channels c JOIN members m ON m.server_id = c.server_id WHERE m.user_id = ?1
     UNION SELECT 'dm:' || thread_id FROM dm_members WHERE user_id = ?1
     UNION SELECT room FROM room_history WHERE user_id = ?1`,
    userId,
  );
  return rows.map((r) => r.room);
}

/** ก่อนลบห้อง/เซิร์ฟเวอร์: บันทึกผู้เขียนทุกคนในห้องนั้นไว้ (ข้อความยังอยู่ใน DO) */
export async function rememberAuthorsOf(ctx: Ctx, rooms: string[]): Promise<void> {
  const ns = ctx.env.CHAT_ROOM;
  for (const room of rooms.slice(0, 500)) {
    let authors: string[] = [];
    try {
      authors = await ns.get(ns.idFromName(room)).authors();
    } catch {
      continue; // ห้องไม่เคยเปิด
    }
    for (let i = 0; i < authors.length; i += 50) {
      await ctx.db.batch(
        authors.slice(i, i + 50).map((u) =>
          ctx.db
            .prepare(
              `INSERT INTO room_history (user_id, room, left_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1)
               ON CONFLICT (user_id, room) DO UPDATE SET left_at = excluded.left_at`,
            )
            .bind(u, room, ctx.now()),
        ),
      );
    }
  }
}
