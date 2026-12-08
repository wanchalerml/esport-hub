/**
 * รูปเกม (#esport-lumivara-logo) — ห้ามให้เบราว์เซอร์โหลดรูปจากโดเมนอื่นตรง (IP ผู้ใช้หลุด)
 * - Lumivara (เกมในเครือ): ไฟล์ static ใน repo (public/games) ไม่ hotlink เว็บเกม
 * - เกมอื่นที่มีปก (Twitch/IGDB): ผ่าน /m/c/<game id> = Worker ดึง + cache ฝั่งเรา
 */
export const LUMIVARA_ID = "g-lumivara";
export const LUMIVARA_LOGO = "/chat/games/lumivara-logo.webp";
export const LUMIVARA_ALT = "Lumivara Online";
export const lumivaraIcon = (px: number) => (px > 64 ? "/chat/games/lumivara-icon-128.webp" : "/chat/games/lumivara-icon-64.webp");

/** ไอคอน/ปกเกม: null = ใช้ตัวอักษร */
export function gameArt(g: { id: string; cover_url?: string | null }, px = 64): string | null {
  if (g.id === LUMIVARA_ID) return lumivaraIcon(px);
  return g.cover_url ? `/chat/m/c/${encodeURIComponent(g.id)}` : null;
}
