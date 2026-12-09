import { iconUrl } from "@/lib/icon-version";

/**
 * โลโก้ v3 (#arena-logo-v3-chat · Kelvin 9 ธ.ค. 2569 22:51 "ใช้โลโก้ตัวใหม่") — ไฟล์ชุดกลางจาก repo arena-superapp
 * (public/_shell/icon.svg = brand/arena-logo-v3-navy.svg) ห้ามวาดใหม่/ทำเวอร์ชันเอง · คัดลอกด้วย scripts/make-icons.py
 * เวกเตอร์ไฟล์เดียวคมทุกขนาด 16–512 · พื้น navy มีมุมโค้งในตัว · ต่อ ?v= (เปลี่ยนโลโก้ = URL ใหม่)
 */
export const LOGO_SRC = iconUrl("/chat/icons/arena-icon.svg");

export const LOGO_ALT = "AaiixZ Arena";

/** ทุกขนาดใช้ไฟล์เดียว (เวกเตอร์) — คงฟังก์ชันไว้ให้ <Logo size> เดิม */
export const logoSrc = (): string => LOGO_SRC;
