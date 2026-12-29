/**
 * รูป ไฟล์ ลิงก์ ในห้อง (#room-media · issue #208 PR 2) — อ่านจาก DO ของห้องนั้น (ตรวจสิทธิ์ห้องทุกครั้ง)
 * ผู้เยาว์ + คนแปลกหน้า: ลิงก์และชื่อไฟล์ไม่ออกจาก server (หน้าเว็บขึ้นว่า "ซ่อน") · รูป = เบลอเหมือนในห้อง
 */
import type { MediaKind, MediaPage } from "../../realtime/protocol";
import { requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { invalid } from "../errors";
import { authorViews } from "./viewer-rules";

const KINDS = ["photo", "file", "link"];

export async function roomMedia(ctx: Ctx, room: string, kind: string | null, before: number | null): Promise<MediaPage> {
  const uid = await requireActive(ctx);
  const a = await requireRoom(ctx, room);
  if (!KINDS.includes(kind ?? "")) throw invalid("invalid_kind");
  const from = Number.isSafeInteger(before) && before! > 0 ? before : null;
  const page = await ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(a.room)).mediaList(a.room, uid, kind as MediaKind, from);
  const views = await authorViews(ctx, uid, page.items.map((i) => i.author_id));
  return {
    next: page.next,
    items: page.items.map((i) => {
      const v = views.get(i.author_id)!;
      return { ...i, files: v.hideFile ? undefined : i.files, links: v.guard ? undefined : i.links, ...(v.guard ? { guard: true } : {}) };
    }),
  };
}
