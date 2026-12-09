/**
 * #arena-responsive-chat (แผน v9 superapp-31): จุดแบ่งเลย์เอาต์แชท — ใช้ทั้ง CSS (globals.css) และ JS (ChatPane)
 * <768 = หน้าเดียว (รายการ → ห้อง) · ≥1024 หรือ ≥768 แนวนอน = สองช่อง (รายการซ้าย 320–380 + ห้องขวา)
 * แนวนอนต้องสูง ≥500 ด้วย: มือถือแนวนอน (844×390) ยังเป็นหน้าเดียว (ห้องแชทเหลือที่น้อยเกินถ้าแบ่ง)
 */
export const TWO_PANE = "(min-width: 1024px), (min-width: 768px) and (orientation: landscape) and (min-height: 500px)";
