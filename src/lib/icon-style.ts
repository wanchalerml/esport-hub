import type { IconName } from "./icon-data";

/**
 * แบบไอคอนวิดีโอคอล/แนบรูป (#esport-ui-icons-fix1) — Kelvin เลือกจาก docs/review/ui-icons/video-camera-options.webp
 * เปลี่ยนตัวอักษรตรงนี้ที่เดียว: "a" | "b" | "c" · ค่าเริ่มต้น (ก)
 * แนบ (ค) = ปุ่ม + เดียวเปิดเมนู รูป/สติกเกอร์ (ช่องพิมพ์เหลือปุ่มเดียว)
 */
export type IconVariant = "a" | "b" | "c";
export const ICON_STYLE: { video: IconVariant; attach: IconVariant } = { video: "a", attach: "a" };

export const VIDEO_ICON: IconName = `video-${ICON_STYLE.video}`;
export const ATTACH_ICON: IconName = `attach-${ICON_STYLE.attach}`;
export const ATTACH_MENU = ICON_STYLE.attach === "c";
export const PHONE_ICON: IconName = "phone-d";
export const SEND_ICON: IconName = "send-d";
export const STICKER_ICON: IconName = "sticker-d";
