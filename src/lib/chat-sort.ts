/** #chat-pin: ลำดับรายการแชท — ใช้ทั้งฝั่งเซิร์ฟเวอร์ (services/chats) และ client (ChatList) */
/** ห้องที่ปักอยู่บนสุด (ปักล่าสุดก่อน) แล้วตามด้วยข้อความล่าสุด — ใช้ร่วมกับฝั่ง client (ChatList) */
export function compareChats(a: { pinned_at: number | null; sort?: number; last_at: number | null }, b: { pinned_at: number | null; sort?: number; last_at: number | null }): number {
  if (a.pinned_at !== null || b.pinned_at !== null) return (b.pinned_at ?? -1) - (a.pinned_at ?? -1);
  return (b.sort ?? b.last_at ?? 0) - (a.sort ?? a.last_at ?? 0);
}
