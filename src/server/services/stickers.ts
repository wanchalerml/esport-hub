import type { Ctx } from "../ctx";
import { all, first } from "../db";

/** แพ็กที่เผยแพร่แล้ว (ทุกคนเห็น รวม anon) */
export async function listStickerPacks(ctx: Ctx) {
  const rows = await all<{ pack_id: string; slug: string; pack_name: string; source: string; id: string; name: string; r2_key: string }>(
    ctx.db,
    `SELECT p.id AS pack_id, p.slug, p.name AS pack_name, p.source, s.id, s.name, s.r2_key
     FROM sticker_packs p JOIN stickers s ON s.pack_id = p.id
     WHERE p.is_published = 1 ORDER BY p.created_at, s.position`,
  );
  const packs = new Map<string, { id: string; slug: string; name: string; stickers: { id: string; name: string; url: string }[] }>();
  for (const r of rows) {
    const p = packs.get(r.pack_id) ?? { id: r.pack_id, slug: r.slug, name: r.pack_name, stickers: [] };
    p.stickers.push({ id: r.id, name: r.name, url: stickerUrl(r.source, r.r2_key) });
    packs.set(r.pack_id, p);
  }
  return [...packs.values()];
}

/** static = ไฟล์ใน public/stickers (static assets: ฟรี ไม่นับคำขอ Worker) · r2 = ผ่าน /api/media */
export function stickerUrl(source: string, key: string): string {
  return source === "static" ? `/stickers/${key.slice("stk/".length)}` : `/api/media/${key}`;
}

export type StickerPack = Awaited<ReturnType<typeof listStickerPacks>>[number];

/** ใช้ใน Durable Object ตอนส่งสติกเกอร์ */
export async function isPublishedSticker(db: D1Database, stickerId: string): Promise<boolean> {
  return !!(await first(
    db,
    "SELECT 1 AS x FROM stickers s JOIN sticker_packs p ON p.id = s.pack_id WHERE s.id = ? AND p.is_published = 1",
    stickerId,
  ));
}

/** ไฟล์สติกเกอร์ใน R2 เปิดสาธารณะได้เฉพาะของแพ็กที่เผยแพร่แล้ว */
export async function isPublicStickerKey(db: D1Database, key: string): Promise<boolean> {
  return !!(await first(
    db,
    "SELECT 1 AS x FROM stickers s JOIN sticker_packs p ON p.id = s.pack_id WHERE s.r2_key = ? AND p.is_published = 1",
    key,
  ));
}
