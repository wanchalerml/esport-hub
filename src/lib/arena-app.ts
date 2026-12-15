/**
 * #premium-hide-in-app (Kelvin 15 ธ.ค. · Google Play): แอป Android ของ Arena ส่ง User-Agent ที่มี "ArenaApp/1"
 * ในแอป = ซ่อนปุ่ม/หน้าซื้อ Arena Premium ทั้งหมด (ไม่ขายผ่านแอป · ไม่แตะระบบเงิน)
 * ใช้: <html data-arena-app> (layout) + CSS html[data-arena-app] [data-premium-buy] { display:none }
 * ปุ่ม/ลิงก์ซื้อ Premium ใหม่ทุกอันต้องใส่ data-premium-buy (ตอนนี้ repo นี้ยังไม่มีปุ่มซื้อ)
 */
export const ARENA_APP_UA = /\bArenaApp\/1(?:[.\s;)]|$)/;
export function isArenaApp(ua: string | null | undefined): boolean {
  return !!ua && ARENA_APP_UA.test(ua);
}
