// เขียนโดย scripts/make-icons.py — hash ของไฟล์ไอคอน · ทุกลิงก์ไอคอนต่อ ?v=ICON_V (#arena-logo-v3-chat)
export const ICON_V = "530dcb3f";

/** "/chat/icons/x.png" → "/chat/icons/x.png?v=ICON_V" (โลโก้ใหม่ = URL ใหม่ ไม่ค้างแคช) */
export const iconUrl = (p: string): string => `${p}?v=${ICON_V}`;
