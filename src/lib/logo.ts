import { iconUrl } from "@/lib/icon-version";

/**
 * โลโก้ AaiixZ "A นำทาง" (#chat-logo issue #199 · Kelvin เลือกแบบ ค 27 ธ.ค. 2569 16:52) — ไฟล์ชุดกลางจาก repo arena-superapp
 * (public/_shell/icon.svg = brand/aaiixz/AppIcons/aaiixz-icon.svg) ห้ามวาดใหม่/ทำเวอร์ชันเอง · คัดลอกด้วย scripts/make-icons.py
 * เวกเตอร์ไฟล์เดียวคมทุกขนาด 16–512 · พื้น navy มีมุมโค้งในตัว · ต่อ ?v= (เปลี่ยนโลโก้ = URL ใหม่)
 */
export const LOGO_SRC = iconUrl("/chat/icons/arena-icon.svg");
/** #ui-refresh-chat: ตัว A ไม่มีกล่อง navy (brand/aaiixz/Logos/aaiixz-mark.svg ไฟล์เดิม) — หัว/แถบ/หน้าเข้าสู่ระบบพื้นสว่างแบบแอป */
export const LOGO_MARK_SRC = iconUrl("/chat/icons/arena-mark.svg");

/**
 * #brand-aaiixz-chat (Kelvin 27 ธ.ค. 01:31/01:43): ชื่อแชท = AaiixZ Chat (เลิกใช้ชื่อ Arena ทุกจุดที่ผู้ใช้เห็น)
 * แอปรวม = AaiixZ Super Apps · ใต้ไอคอนแอป Android = AaiixZ · โดเมน/ไฟล์/ตัวแปร/cookie ยังชื่อ arena เดิม (เปลี่ยน = ผู้ใช้หลุด)
 */
export const APP_NAME = "AaiixZ Chat";
/** ชื่อในเมนูแชร์ของเครื่อง = ชื่อที่เครื่องแสดงจริง */
export const APP_SHARE_NAME = { android: "AaiixZ", pwa: APP_NAME } as const;

export const LOGO_ALT = APP_NAME;

/** app = ไอคอนแอปในกล่อง (หน้าติดตั้ง/แจ้งเตือน = หน้าตาไอคอนบนเครื่อง) · ปกติ = ตัว A ล้วน */
export const logoSrc = (app = false): string => (app ? LOGO_SRC : LOGO_MARK_SRC);
