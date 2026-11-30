import type { Ctx } from "../ctx";
import { all, first } from "../db";

/** แพ็กที่เผยแพร่แล้ว (ทุกคนเห็น รวม anon) */
export async function listStickerPacks(ctx: Ctx) {
  const rows = await all<{ pack_id: string; slug: string; pack_name: string; id: string; name: string; r2_key: string }>(
    ctx.db,
    `SELECT p.id AS pack_id, p.slug, p.name AS pack_name, s.id, s.name, s.r2_key
     FROM sticker_packs p JOIN stickers s ON s.pack_id = p.id
     WHERE p.is_published = 1 ORDER BY p.created_at, s.position`,
  );
  const packs = new Map<string, { id: string; slug: string; name: string; stickers: { id: string; name: string; url: string }[] }>();
  for (const r of rows) {
    const p = packs.get(r.pack_id) ?? { id: r.pack_id, slug: r.slug, name: r.pack_name, stickers: [] };
    p.stickers.push({ id: r.id, name: r.name, url: `/api/media/${r.r2_key}` });
    packs.set(r.pack_id, p);
  }
  return [...packs.values()];
}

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
