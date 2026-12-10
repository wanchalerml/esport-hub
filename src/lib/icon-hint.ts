/**
 * #icon-refresh-hint-chat (Kelvin 00:30): คนที่ติดตั้ง arena.aaiixz.com เป็นแอปไว้ก่อนโลโก้ v3 → ไอคอนบนหน้าจอหลักยังเป็นรูปเก่า
 * (Android/iPhone ไม่อัปเดตไอคอนแอปที่ติดตั้งแล้วเสมอไป) → แถบครั้งเดียว "มีไอคอนใหม่ ติดตั้งใหม่เพื่ออัปเดต"
 * จำเวอร์ชันไอคอนที่เคยเห็นใน localStorage (try/catch) · โหมด Super Apps (shell ทำเอง) ไม่ขึ้น
 */
export const ICON_SEEN_KEY = "arena-icon-version";

export function shouldShowIconHint(o: { standalone: boolean; superapp: boolean; seen: string | null; current: string }): boolean {
  if (o.superapp || !o.standalone) return false;
  return o.seen !== o.current; // ไม่เคยจำ (ติดตั้งก่อนมีระบบนี้) หรือจำเวอร์ชันเก่า
}

export function readSeen(): string | null {
  try {
    return localStorage.getItem(ICON_SEEN_KEY);
  } catch {
    return null;
  }
}

export function writeSeen(v: string): void {
  try {
    localStorage.setItem(ICON_SEEN_KEY, v);
  } catch {
    /* โหมดส่วนตัว/ปิด storage: ไม่จำได้ ไม่เป็นไร */
  }
}
