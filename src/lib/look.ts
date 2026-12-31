/**
 * หน้าตาแอป: สี (#theme-toggle · issue #260) + พื้นผิว (#glass-ui · issue #252) — cookie เดียวกับแอปหลัก · host-only · Path=/ (app.aaiixz.com ใช้ค่าร่วมกัน · arena.aaiixz.com จำแยกเพราะคนละ origin)
 * - arena_theme = light | dark | auto · ไม่มี/ค่าแปลก = light (เครื่องโหมดมืดที่ไม่เคยเลือก = สว่าง)
 * - arena_look = glass-b | glass-a | solid · ไม่มี/ค่าแปลก = glass-b → <html data-arena-look="…"> ทุกหน้า (CSS ท้าย globals.css)
 * - <html data-arena-theme="dark"> เฉพาะตอนผลเป็นมืด
 * - เซิร์ฟเวอร์ใส่ค่ามาในหน้าแรก + lookScript ใน <head> อ่าน cookie ซ้ำก่อนวาด (หน้าที่ service worker เก็บไว้ก่อนเปลี่ยน + โหมดตามเครื่อง)
 * - ที่นี่ที่เดียวที่ดูโหมดสีของเครื่องได้ และดูเฉพาะเมื่อผู้ใช้เลือก "ตามเครื่อง" (test/ui-refresh.test.ts ล็อก)
 */
export const THEMES = ["light", "dark", "auto"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "arena_theme";
export const LOOKS = ["glass-b", "glass-a", "solid"] as const;
export type Look = (typeof LOOKS)[number];
export const LOOK_COOKIE = "arena_look";

export const asTheme = (v: string | null | undefined): Theme => THEMES.find((x) => x === v) ?? "light";
export const asLook = (v: string | null | undefined): Look => LOOKS.find((x) => x === v) ?? "glass-b";

/** สีแถบสถานะของเครื่อง = สีหัวหน้า (--card) */
export const THEME_COLOR = { light: "#FFFFFF", dark: "#111A2E", darkGlass: "#0A1020" } as const;

/** ค่าที่เซิร์ฟเวอร์ใส่บน <html> (auto = สคริปต์ตัดสินบนเครื่อง) */
export const htmlLook = (theme: Theme, look: Look) => ({ "data-arena-theme": theme === "dark" ? "dark" : undefined, "data-arena-look": look });

/**
 * <head> ก่อนวาดหน้า — CSP เดิมอนุญาต inline · สัญญา window.arenaLook.get/set + event "arena-look" เหมือน nav.js ของแอป
 * (docs/look-contract.md ใน arena-superapp) · ในแอป nav.js มาทีหลังแล้วทับได้: กติกาตัดสินต้องเหมือนกันเป๊ะ ไม่งั้นสองตัวแย่งกันตั้งค่า
 * data-arena-look = ที่วาดจริง: เบลอไม่ได้/ขอลดความโปร่งใส/เพิ่มความต่างสี/บังคับสี = solid (cookie ยังจำที่เลือก)
 */
export const LOOK_SCRIPT = `(function(){try{var d=document,h=d.documentElement,w=window,V={theme:${JSON.stringify(THEMES)},look:${JSON.stringify(LOOKS)}},c,q=["(prefers-color-scheme: dark)","(prefers-reduced-transparency: reduce)","(prefers-contrast: more)","(forced-colors: active)"].map(function(x){return matchMedia(x)});
function g(k){var r=d.cookie.match("(?:^|; )arena_"+k+"=([^;]*)");return r&&V[k].indexOf(r[1])>=0?r[1]:V[k][0]}
function s(k,v){if(h.getAttribute(k)!==v){if(v)h.setAttribute(k,v);else h.removeAttribute(k);return 1}return 0}
function u(p){return w.CSS&&CSS.supports&&CSS.supports("("+p+"backdrop-filter:blur(1px))")}
function a(){var t=g("theme"),k=t==="dark"||t==="auto"&&q[0].matches,l=q[1].matches||q[2].matches||q[3].matches||!(u("")||u("-webkit-"))?"solid":g("look");
var n=s("data-arena-theme",k?"dark":null)+s("data-arena-look",l),v=!k?"${THEME_COLOR.light}":l==="solid"?"${THEME_COLOR.dark}":"${THEME_COLOR.darkGlass}";
if(!c){c=d.createElement("meta");c.name="theme-color"}if(c.content!==v)c.content=v;if(!c.isConnected)d.head.appendChild(c);if(n)d.dispatchEvent(new CustomEvent("arena-look"))}
w.arenaLook=w.arenaLook||{get:g,set:function(k,v){if(!V[k]||V[k].indexOf(v)<0)return false;d.cookie="arena_"+k+"="+v+"; Path=/; Max-Age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"");a();return true}};
a();q.forEach(function(m){m.addEventListener("change",a)});addEventListener("pageshow",a);d.addEventListener("visibilitychange",a);d.addEventListener("DOMContentLoaded",a);
new MutationObserver(a).observe(h,{attributes:true,attributeFilter:["data-arena-theme","data-arena-look"]})}catch(e){}})()`;
