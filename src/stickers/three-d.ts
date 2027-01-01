/**
 * #stickers-3d + #sticker-auto-lang (issue #254): ข้อความเก็บแค่รหัสสติกเกอร์ · คำ/ภาพ/ชื่ออ่านออกเสียงเลือกตามภาษาแอปของคนที่เปิดดู
 * ไฟล์ประกอบตอน build (scripts/stickers-3d.mjs) · แก้ภาพหรือคำ = เพิ่ม VERSION ทั้งสองที่ (service worker จำตาม URL)
 */
import data from "./stickers-3d.json";

export const VERSION = 1;
const LANG = { th: "th", lo: "lo", en: "en", "zh-Hans": "zh", ko: "ko", vi: "vi" } as const;
type Lang = (typeof LANG)[keyof typeof LANG];
/** ภาษาไม่รู้จัก = อังกฤษ */
export const stickerLang = (locale: string | null | undefined): Lang => (locale && Object.hasOwn(LANG, locale) ? LANG[locale as keyof typeof LANG] : "en");

const PACKS = new Map<string, (typeof data)[number]>(data.map((p) => [`pack-3d-${p.slug}`, p]));
const WORDS = new Map<string, Record<Lang, string>>(data.flatMap((p) => p.stickers.map((s) => [`stk-3d-${p.slug}-${s.name}`, s.words] as const)));

export const stickerWord = (id: string, locale: string | null | undefined): string | null => WORDS.get(id)?.[stickerLang(locale)] ?? null;
export const packName = (id: string, locale: string | null | undefined): string | null => PACKS.get(id)?.names[stickerLang(locale)] ?? null;
export const packIcon = (id: string): string | null => (PACKS.has(id) ? `/stickers/3d-tab/${PACKS.get(id)!.slug}.webp` : null);

/** r2_key ใน D1 = stk/3d/<ชุด>/<ชื่อ>.svg → ไฟล์ตามภาษา · null = ไม่ใช่สติกเกอร์ 3D */
export const path3d = (key: string, locale: string | null | undefined): string | null =>
  key.startsWith("stk/3d/") ? `/stickers/3d-${VERSION}/${stickerLang(locale)}/${key.slice("stk/3d/".length)}` : null;
