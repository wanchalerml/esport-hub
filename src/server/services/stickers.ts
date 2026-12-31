import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { packIcon, packName, path3d, stickerWord } from "@/stickers/three-d";
import { withBase } from "@/lib/base-path";

/** แพ็กที่เผยแพร่แล้ว (ทุกคนเห็น รวม anon) · locale = ภาษาแอปของคนดู (#sticker-auto-lang) · คำค้นอยู่ในก้อนของตัวเลือก ไม่ส่งมากับหน้า */
export async function listStickerPacks(ctx: Ctx, locale?: string | null) {
  const rows = await all<{ pack_id: string; slug: string; pack_name: string; source: string; id: string; name: string; r2_key: string; animated: number }>(
    ctx.db,
    `SELECT p.id AS pack_id, p.slug, p.name AS pack_name, p.source, s.id, s.name, s.r2_key, s.animated
     FROM sticker_packs p JOIN stickers s ON s.pack_id = p.id
     WHERE p.is_published = 1 ORDER BY p.created_at, s.position`,
  );
  const packs = new Map<string, { id: string; slug: string; name: string; icon: string; stickers: { id: string; name: string; url: string; still: string; animated: boolean }[] }>();
  for (const r of rows) {
    const url = stickerUrl(r.source, r.r2_key, locale);
    const animated = r.animated === 1 && r.source === "static";
    // ภาพนิ่ง (ตัวเลือก/ลดการเคลื่อนไหว): public/stickers/<pack>/still/<name>.svg
    const still = animated ? url.replace(/\/([^/]+)$/, "/still/$1") : url;
    const icon = packIcon(r.pack_id);
    const p = packs.get(r.pack_id) ?? { id: r.pack_id, slug: r.slug, name: packName(r.pack_id, locale) ?? r.pack_name, icon: icon ? withBase(icon) : still, stickers: [] };
    p.stickers.push({ id: r.id, name: stickerWord(r.id, locale) ?? r.name, url, still, animated });
    packs.set(r.pack_id, p);
  }
  return [...packs.values()];
}

/** static = ไฟล์ใน public/stickers (static assets: ฟรี ไม่นับคำขอ Worker) · r2 = ผ่าน /api/media */
export function stickerUrl(source: string, key: string, locale?: string | null): string {
  return withBase(source === "static" ? path3d(key, locale) ?? `/stickers/${key.slice("stk/".length)}` : `/api/media/${key}`);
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
