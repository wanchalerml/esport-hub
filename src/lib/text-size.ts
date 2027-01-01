/**
 * #text-size-web (issue #244 · คู่กับ arena-superapp issue #156): ขนาดตัวหนังสือที่เลือกไว้ในเครื่องนี้
 * - localStorage "aaiixz-text-size" = 70|80|90|100|115|130|150 · ไม่มี/อ่านไม่ได้/ค่าอื่น = 100 · ไม่ส่งขึ้นเซิร์ฟเวอร์
 * - วิธีเดียวกับแอป: <html style="--arena-ts: 1.15"> แล้วทุก font-size คูณตัวแปรนี้ (ไม่ใช้ zoom ทั้งหน้า ปุ่มจึงไม่เล็กลง)
 * - ในแอป Android แอปย่อ/ขยายให้แล้ว → เป็น 1 เสมอ (ไม่งั้นคูณซ้ำสองชั้น)
 */
export const TEXT_SIZE_KEY = "aaiixz-text-size";
export const TEXT_SIZES = ["70", "80", "90", "100", "115", "130", "150"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
/** แจ้งหน้าเดียวกันว่าเพิ่งเลือก — ชื่อเดียวกับ nav.js ของแอป แถบล่างจึงวัดที่ใหม่พร้อมกัน */
export const TEXT_SIZE_EVENT = "arena:text-size";

export const asTextSize = (v: unknown): TextSize => (TEXT_SIZES as readonly unknown[]).includes(v) ? (v as TextSize) : "100";
/** ขนาดใน style ของ React: ts(22) = 22px × ขนาดที่เลือก */
export const ts = (px: number) => `calc(${px}px * var(--arena-ts, 1))`;

/** <head> ก่อนวาดหน้า (CSP เดิมอนุญาต inline) · กติกาต้องเหมือน textScale() ใน nav.js ของแอป เพราะในแอปทั้งสองตัวเขียนค่าเดียวกัน */
export const TEXT_SIZE_SCRIPT = `(function(){var K="${TEXT_SIZE_KEY}",w=window,s=document.documentElement.style;
function a(){var v=null;try{if(!w.ArenaAndroid&&!/\\bArenaApp\\//.test(navigator.userAgent))v=w.localStorage.getItem(K)}catch(e){}
if(v!=="100"&&/^(${TEXT_SIZES.join("|")})$/.test(v||""))s.setProperty("--arena-ts",String(v/100));else s.removeProperty("--arena-ts")}
a();w.addEventListener("${TEXT_SIZE_EVENT}",a);w.addEventListener("storage",function(e){if(!e.key||e.key===K)a()});w.addEventListener("pageshow",function(e){if(e.persisted)a()})})()`;
