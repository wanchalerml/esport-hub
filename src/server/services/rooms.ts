import { requireRoom, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, run } from "../db";

/** ตัดการเชื่อมต่อ WebSocket ของ userId (null = ทุกคน) ในห้องที่ระบุ หลังถูกเตะ/ออก/ลบห้อง/บล็อก */
export async function disconnectFromRooms(ctx: Ctx, rooms: string[], userId: string | null) {
  const ns = ctx.env.CHAT_ROOM;
  if (!ns) return;
  await Promise.all(
    rooms.map(async (room) => {
      try {
        await ns.get(ns.idFromName(room)).disconnect(userId);
      } catch {
        // ห้องที่ไม่เคยเปิดใช้ ไม่มีอะไรต้องตัด
      }
    }),
  );
}

export async function markRead(ctx: Ctx, room: string) {
  const uid = requireUser(ctx);
  await requireRoom(ctx, room);
  await run(
    ctx.db,
    `INSERT INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id, room) DO UPDATE SET last_read_at = excluded.last_read_at`,
    uid,
    room,
    ctx.now(),
  );
}

/** ห้องที่ยังไม่อ่าน (มีข้อความหลังเวลาที่อ่านล่าสุด) ของผู้ใช้ปัจจุบัน */
export async function unreadRooms(ctx: Ctx): Promise<string[]> {
  const uid = requireUser(ctx);
  const rows = await all<{ room: string }>(
    ctx.db,
    `SELECT 'channel:' || c.id AS room FROM channels c
       JOIN members m ON m.server_id = c.server_id AND m.user_id = ?1
       LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'channel:' || c.id
     WHERE c.last_message_at IS NOT NULL AND c.last_message_at > coalesce(r.last_read_at, 0)
     UNION ALL
     SELECT 'dm:' || t.id FROM dm_threads t
       JOIN dm_members d ON d.thread_id = t.id AND d.user_id = ?1
       LEFT JOIN read_states r ON r.user_id = ?1 AND r.room = 'dm:' || t.id
     WHERE t.last_message_at IS NOT NULL AND t.last_message_at > coalesce(r.last_read_at, 0)`,
    uid,
  );
  return rows.map((r) => r.room);
}
