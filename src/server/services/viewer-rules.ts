/**
 * กติกาผู้เยาว์/คนแปลกหน้าฝั่ง server (เดียวกับในห้อง: directory.roomInfo.trusted + files.mayReceiveFile) สำหรับหน้ารวมที่ไม่ได้เปิดห้อง
 * guard = ซ่อนลิงก์ + เบลอรูป · hideFile = ไม่บอกชื่อไฟล์
 */
import { ageGroupOf } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";

export interface AuthorView {
  name: string | null;
  guard: boolean;
  hideFile: boolean;
}

export async function authorViews(ctx: Ctx, uid: string, authors: Iterable<string>): Promise<Map<string, AuthorView>> {
  const ids = [...new Set(authors)];
  if (!ids.length) return new Map();
  const [me, people] = await Promise.all([
    first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid),
    all<{ id: string; name: string | null; shares: number; friend: number }>(
      ctx.db,
      `SELECT p.id, coalesce(p.display_name, p.username) AS name,
              EXISTS (SELECT 1 FROM members a JOIN members b ON b.server_id = a.server_id WHERE a.user_id = ?1 AND b.user_id = p.id) AS shares,
              EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = min(?1, p.id) AND f.user_b = max(?1, p.id)) AS friend
       FROM profiles p WHERE p.id IN (SELECT value FROM json_each(?2))`,
      uid,
      JSON.stringify(ids),
    ),
  ]);
  const teen = ageGroupOf(me?.birth_date ?? null, ctx.now()) !== "adult";
  const by = new Map(people.map((p) => [p.id, p]));
  return new Map(
    ids.map((id) => {
      const p = by.get(id);
      const guard = teen && id !== uid && !p?.shares;
      return [id, { name: p?.name ?? null, guard, hideFile: guard && !p?.friend }];
    }),
  );
}
