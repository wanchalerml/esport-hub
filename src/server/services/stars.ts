/**
 * ข้อความติดดาว (#msg-pin-star · issue #208 PR 1) — เห็นคนเดียว · รายการอยู่ใน UserHub ของเจ้าของ (ห้อง + id + เวลา เท่านั้น)
 * เนื้อหาดึงสดจาก DO ของห้องทุกครั้งที่เปิดหน้า หลังตรวจว่ายังอ่านห้องได้ → ออกจากห้อง/ข้อความถูกลบ = หายจากรายการ (และลบดาวทิ้ง)
 */
import type { ReplyPreview } from "../../realtime/protocol";
import { ageGroupOf, readableRooms, requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { invalid, notFound } from "../errors";

export const STAR_MAX = 1000;
export const STAR_PAGE = 20;

const hubOf = (ctx: Ctx, uid: string) => ctx.env.USER_HUB.get(ctx.env.USER_HUB.idFromName(uid));

export async function setStar(ctx: Ctx, room: string, id: string, starred: boolean): Promise<{ starred: boolean }> {
  const uid = await requireActive(ctx);
  const a = await requireRoom(ctx, room);
  if (!starred) {
    await hubOf(ctx, uid).starDrop([{ n: 0, room: a.room, message_id: id, at: 0 }]);
    return { starred: false };
  }
  const found = await ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(a.room)).starPreviews(a.room, [id]);
  if (!found.length) throw notFound("message_unavailable");
  if (!(await hubOf(ctx, uid).starAdd(a.room, id, STAR_MAX))) throw invalid("star_limit");
  return { starred: true };
}

export interface StarItem {
  room: string;
  room_title: string;
  preview: ReplyPreview;
  created_at: number;
  author: string | null;
  mine: boolean;
  /** กติกาผู้เยาว์/คนแปลกหน้าเดียวกับในห้อง: ซ่อนลิงก์ + เบลอรูป · ไม่บอกชื่อไฟล์ */
  guard: boolean;
  hide_file: boolean;
}
export interface StarPage {
  items: StarItem[];
  next: number | null;
  /** บางห้องเปิดอ่านไม่ได้ชั่วคราว (ดาวยังอยู่) */
  partial: boolean;
}

export async function listStars(ctx: Ctx, before: number | null = null): Promise<StarPage> {
  const uid = await requireActive(ctx);
  const hub = hubOf(ctx, uid);
  const refs = await hub.starList(before, STAR_PAGE + 1);
  const page = refs.slice(0, STAR_PAGE);
  const next = refs.length > STAR_PAGE ? page.at(-1)!.n : null;
  if (!page.length) return { items: [], next, partial: false };
  const rooms = [...new Set(page.map((r) => r.room))];
  const ok = await readableRooms(ctx.db, uid, rooms, ctx.now());
  let partial = false;
  const failed = new Set<string>();
  const found = new Map<string, ReplyPreview & { created_at: number }>();
  await Promise.all(
    [...ok].map(async (room) => {
      try {
        const list = await ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room)).starPreviews(room, page.filter((r) => r.room === room).map((r) => r.message_id));
        for (const p of list) found.set(`${room}/${p.id}`, p);
      } catch {
        partial = true;
        failed.add(room);
      }
    }),
  );
  const gone = page.filter((r) => !failed.has(r.room) && !found.has(`${r.room}/${r.message_id}`));
  if (gone.length) await hub.starDrop(gone);

  const authors = JSON.stringify([...new Set([...found.values()].map((p) => p.author_id!))]);
  const [me, people, titles] = await Promise.all([
    first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", uid),
    all<{ id: string; name: string | null; shares: number; friend: number }>(
      ctx.db,
      `SELECT p.id, coalesce(p.display_name, p.username) AS name,
              EXISTS (SELECT 1 FROM members a JOIN members b ON b.server_id = a.server_id WHERE a.user_id = ?1 AND b.user_id = p.id) AS shares,
              EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = min(?1, p.id) AND f.user_b = max(?1, p.id)) AS friend
       FROM profiles p WHERE p.id IN (SELECT value FROM json_each(?2))`,
      uid,
      authors,
    ),
    roomTitles(ctx, uid, [...ok]),
  ]);
  const teen = ageGroupOf(me?.birth_date ?? null, ctx.now()) !== "adult";
  const by = new Map(people.map((p) => [p.id, p]));
  const items = page.flatMap((r): StarItem[] => {
    const p = found.get(`${r.room}/${r.message_id}`);
    if (!p) return [];
    const { created_at, ...preview } = p;
    const who = by.get(p.author_id!);
    const mine = p.author_id === uid;
    const known = !teen || mine || !!who?.shares;
    const hide_file = !known && !who?.friend;
    if (hide_file && preview.kind === "file") delete preview.text;
    return [{ room: r.room, room_title: titles.get(r.room) ?? "", preview, created_at, author: who?.name ?? null, mine, guard: !known, hide_file }];
  });
  return { items, next, partial };
}

async function roomTitles(ctx: Ctx, uid: string, rooms: string[]): Promise<Map<string, string>> {
  const list = JSON.stringify(rooms);
  const rows = await all<{ room: string; title: string | null }>(
    ctx.db,
    `SELECT 'dm:' || t.id AS room, coalesce(t.name, (SELECT group_concat(coalesce(p.display_name, p.username, '?'), ', ') FROM dm_members x JOIN profiles p ON p.id = x.user_id WHERE x.thread_id = t.id AND x.user_id <> ?1), 'DM') AS title
     FROM dm_threads t WHERE t.id IN (SELECT substr(value, 4) FROM json_each(?2) WHERE value LIKE 'dm:%')
     UNION ALL SELECT 'channel:' || c.id, s.name || ' #' || c.name FROM channels c JOIN servers s ON s.id = c.server_id WHERE c.id IN (SELECT substr(value, 9) FROM json_each(?2) WHERE value LIKE 'channel:%')`,
    uid,
    list,
  );
  return new Map(rows.map((r) => [r.room, r.title ?? ""]));
}

/** ส่งออกข้อมูลตาม PDPA */
export async function exportStars(ctx: Ctx, uid: string): Promise<{ room: string; message_id: string; at: number }[]> {
  return (await hubOf(ctx, uid).starList(null, STAR_MAX)).map(({ room, message_id, at }) => ({ room, message_id, at }));
}
/** ลบบัญชี */
export async function clearStars(ctx: Ctx, uid: string): Promise<void> {
  await hubOf(ctx, uid).starClear();
}
