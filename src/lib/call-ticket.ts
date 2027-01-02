/**
 * #chat-pr-sweep-fix173: ตั๋วโทรเองใช้ครั้งเดียว (แท็บนี้เท่านั้น · อายุ 30 วิ) — ตั้งจากปุ่มในแอปหลังผู้ใช้กดโทรเท่านั้น
 * ลิงก์ ?call= จากภายนอกไม่มีตั๋ว = ห้องขึ้นปุ่มถามก่อน · to = id คู่สนทนา (เมนูชื่อ) หรือห้อง dm:… (#tap-callback รายการแชท)
 */
const CALL_TICKET = "arena:call-ticket";
const CALL_TICKET_MS = 30_000;
export type CallMedia = "voice" | "video";
export function setCallTicket(to: string, media: CallMedia) {
  try {
    sessionStorage.setItem(CALL_TICKET, JSON.stringify({ to, media, at: Date.now() }));
  } catch {}
}
export function takeCallTicket(): { to: string; media: CallMedia } | null {
  try {
    const raw = sessionStorage.getItem(CALL_TICKET);
    sessionStorage.removeItem(CALL_TICKET);
    if (!raw) return null;
    const t = JSON.parse(raw) as { to?: unknown; media?: unknown; at?: unknown };
    if (typeof t.to !== "string" || (t.media !== "voice" && t.media !== "video") || typeof t.at !== "number") return null;
    if (Date.now() - t.at > CALL_TICKET_MS || t.at > Date.now()) return null;
    return { to: t.to, media: t.media };
  } catch {
    return null;
  }
}
