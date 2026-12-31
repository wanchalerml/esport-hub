/**
 * สีของแอป (#theme-toggle · issue #260) — cookie เดียวกับแอปหลัก · host-only · Path=/ (app.aaiixz.com ใช้ค่าร่วมกัน · arena.aaiixz.com จำแยกเพราะคนละ origin)
 * - arena_theme = light | dark | auto · ไม่มี/ค่าแปลก = light (เครื่องโหมดมืดที่ไม่เคยเลือก = สว่าง)
 * - <html data-arena-theme="dark"> เฉพาะตอนผลเป็นมืด
 * - เซิร์ฟเวอร์ใส่ค่ามาในหน้าแรก + lookScript ใน <head> อ่าน cookie ซ้ำก่อนวาด (หน้าที่ service worker เก็บไว้ก่อนเปลี่ยน + โหมดตามเครื่อง)
 * - ที่นี่ที่เดียวที่ดูโหมดสีของเครื่องได้ และดูเฉพาะเมื่อผู้ใช้เลือก "ตามเครื่อง" (test/ui-refresh.test.ts ล็อก)
 */
export const THEMES = ["light", "dark", "auto"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "arena_theme";

export const asTheme = (v: string | null | undefined): Theme => THEMES.find((x) => x === v) ?? "light";

/** สีแถบสถานะของเครื่อง = สีหัวหน้า (--card) */
export const THEME_COLOR = { light: "#FFFFFF", dark: "#111A2E" } as const;

/** ค่าที่เซิร์ฟเวอร์ใส่บน <html> (auto = สคริปต์ตัดสินบนเครื่อง) */
export const htmlLook = (theme: Theme) => ({ "data-arena-theme": theme === "dark" ? "dark" : undefined });

/** <head> ก่อนวาดหน้า — CSP เดิมอนุญาต inline · window.arenaLook() = อ่าน cookie แล้วใส่ใหม่ (เรียกหลังผู้ใช้เลือก) */
export const LOOK_SCRIPT = `(function(){try{var d=document,h=d.documentElement,m=matchMedia("(prefers-color-scheme: dark)");
function g(n){var r=d.cookie.match("(?:^|; )"+n+"=([^;]*)");return r?r[1]:""}
function s(k,v){if(h.getAttribute(k)!==v){if(v)h.setAttribute(k,v);else h.removeAttribute(k)}}
function a(){var t=g("${THEME_COOKIE}"),k=t==="dark"||t==="auto"&&m.matches;s("data-arena-theme",k?"dark":null);
var c=d.querySelector('meta[name="theme-color"]'),v=k?"${THEME_COLOR.dark}":"${THEME_COLOR.light}";if(c&&c.content!==v)c.content=v}
a();window.arenaLook=a;m.addEventListener("change",a);addEventListener("pageshow",a);d.addEventListener("visibilitychange",a);d.addEventListener("DOMContentLoaded",a);
new MutationObserver(a).observe(h,{attributes:true,attributeFilter:["data-arena-theme"]})}catch(e){}})()`;

/** ผู้ใช้เลือก → จำ 1 ปี แล้วเปลี่ยนทันที (ไม่โหลดหน้าใหม่) */
export function chooseLook(cookie: typeof THEME_COOKIE, value: Theme) {
  document.cookie = `${cookie}=${value}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
  (window as unknown as { arenaLook?: () => void }).arenaLook?.();
}

export function readLookCookie(name: string): string | undefined {
  return document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];
}
