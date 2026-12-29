// เขียนโดย scripts/make-icons.py — hash ของไฟล์ไอคอน · ทุกลิงก์ไอคอนต่อ ?v=ICON_V (#chat-logo)
export const ICON_V = "f503d634";

/** "/chat/icons/x.png" → "/chat/icons/x.png?v=ICON_V" (โลโก้ใหม่ = URL ใหม่ ไม่ค้างแคช) */
export const iconUrl = (p: string): string => `${p}?v=${ICON_V}`;
