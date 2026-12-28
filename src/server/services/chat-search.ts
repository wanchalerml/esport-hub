/**
 * ค้นหาในห้อง (#chat-search · issue #207 PR 2) — สแกนใน DO ของห้องนั้น (ตรวจสิทธิ์ห้องทุกครั้ง) · คำค้นไม่ลง log/D1/URL
 * ชื่อไฟล์จากคนที่ผู้เยาว์รับไฟล์ไม่ได้ = ไม่ขึ้นผล (กติกาเดียวกับการดาวน์โหลด)
 */
import type { SearchHit, SearchPage } from "../../realtime/protocol";
import { requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { mayReceiveFile } from "./files";

export async function searchRoom(ctx: Ctx, room: string, input: { q?: unknown; before?: unknown }): Promise<SearchPage> {
  const a = await requireRoom(ctx, room);
  const uid = await requireActive(ctx);
  const before = Number.isSafeInteger(input.before) && (input.before as number) > 0 ? (input.before as number) : null;
  const page = await ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(a.room)).search(a.room, uid, String(input.q ?? ""), before);
  const may = new Map<string, boolean>();
  const hits: SearchHit[] = [];
  for (const h of page.hits) {
    if (h.file !== undefined) {
      if (!may.has(h.author_id)) may.set(h.author_id, await mayReceiveFile(ctx, uid, h.author_id));
      if (!may.get(h.author_id)) {
        if (!h.text) continue;
        hits.push({ ...h, file: undefined });
        continue;
      }
    }
    hits.push(h);
  }
  return { hits, next: page.next };
}
