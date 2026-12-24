/**
 * โหมด Arena Super Apps (#arena-wa-mode · Kelvin 7 ธ.ค. 2569)
 * เปิดจาก shell app.aaiixz.com ด้วย ?app=superapp → จำใน sessionStorage (เฉพาะแท็บนั้น) + class html.wa-mode
 * ไม่มี ?app=superapp = arena.aaiixz.com แบบเดิม (Discord) ทุกอย่าง · ไม่มีลิงก์ Premium ในโหมดนี้
 *
 * #arena-nav-chat (Kelvin 8 ธ.ค. 16:39 "รู้สึกว่าคือแอปเดียวกัน") · สัญญา #arena-nav v1 ของ shell:
 * - โหลด <shell>/_shell/nav.js = แถบล่าง 5 แท็บของ Super Apps (ตั้ง html.has-arena-nav + --arena-nav-h · ซ่อนเมื่อ html.arena-nav-hide/คีย์บอร์ด)
 *   โหลดไม่ได้ (404/ออฟไลน์/ไม่ตั้ง has-arena-nav) → /arena-nav-stub.js ของเราเอง (ทำตามสัญญาเดียวกัน)
 * - แท็บที่ไฮไลต์ = "chat" (html[data-arena-tab] + data-tab บน <script>)
 * #arena-top-chat (Kelvin 8 ธ.ค. 19:53 "หน้าตาด้านบนให้เหมือนกันทุกหน้า") · สัญญา nav.js v2:
 * - nav.js วาดหัวบน #arena-top (โลโก้ A + Arena → หน้าหลัก · ตัวเลือกภาษา · ช่อง [data-arena-top-action]) ตั้ง html.has-arena-top + --arena-top-h
 * - เราตั้ง html[data-arena-nav-aware] = หน้าเว้นที่ให้หัว/แถบเอง (nav.js ไม่ต้องเติม padding ให้ body)
 * - html[data-arena-rail-aware] (v3) = เว้นที่ให้ rail ซ้ายเอง (globals.css: body padding-left: var(--arena-rail-w))
 * - โหลด nav.js หลัง React hydrate (event arena-hydrated จาก ArenaLangBridge · กันพลาด 6 วิ)
 * - ของจริงยังเป็น v1 (มีแค่แถบล่าง) → stub ของเราวาดเฉพาะส่วนที่ขาด (หัวบน) · ของจริง v2 (window.arenaNav.version 2) = ไม่โหลด stub แม้วาดช้า (รอ DOMContentLoaded)
 * - #nav-early-css (superapp-dev-25 · สัญญา §3d): <link> <shell>/_shell/nav-early.css ใน <head> ทันทีที่เข้าโหมด (blocking=render) = ตัวแปร --arena-top-h/--arena-nav-h/--arena-rail-w ก่อนเฟรมแรก
 *   ไฟล์ไม่มา/ช้า = globals.css ของเราจองหัว 56px อยู่แล้ว (ไม่พึ่งไฟล์นี้)
 * - ห้องแชท/ห้อง AI (มือถือ): ใส่ arena-nav-hide + arena-top-hide ตั้งแต่สคริปต์ <head> (ก่อน nav.js โหลด · ก่อนเฟรมแรก)
 *   เดิมใส่ใน useEffect ของหน้าห้อง → layout hydrate ก่อน (สตรีม) = nav.js เริ่มก่อน → จองหัว 56px ค้าง (webkit ช้ากว่า = ช่องพิมพ์ล้นจอ 55px)
 *   React (hideArenaNav) ยังนับ/ถอด class ตอนออกจากห้องเหมือนเดิม
 * - (เส้นทางทั้งหมดอยู่ใต้ /chat · #arena-chat-same-origin) · เปิดบน origin ของ shell (app.aaiixz.com/chat) = โหมด Super Apps เสมอ
 * - ยังไม่ล็อกอิน: / → /home · /login → SSO ของ shell เอง (ไม่โชว์หน้า Get started) · มี ?error= = หน้าล็อกอินปกติ (กันวน)
 */
export const APP_MODE_KEY = "arena-app";
export const WA_CLASS = "wa-mode";
export const NAV_HIDE_CLASS = "arena-nav-hide";
/** React hydrate เสร็จ → ค่อยโหลด nav.js (nav.js ของจริงแทรก #arena-top เป็นลูกแรกของ body — ถ้าแทรกก่อน hydrate React จะ render ใหม่ทั้งหน้า ลบแถบ+class ทิ้ง) */
export const HYDRATED_EVENT = "arena-hydrated";
/** สัญญา nav.js v2 §3b: หัวบนซ่อนแยก (arena-nav-hide = แถบล่างอย่างเดียว) */
export const TOP_HIDE_CLASS = "arena-top-hide";
import { NAV_STUB_SRC, type NavConfig } from "./shell-nav";
import { TWO_PANE } from "./layout";
import { locales } from "@/i18n/dict";
const LOCALES: readonly string[] = locales;

/** สคริปต์ใน <head> (ก่อนวาดหน้า กันกะพริบธีม) — CSP เดิมอนุญาต inline */
export function appModeScript(c: NavConfig): string {
  const j = JSON.stringify;
  return `(function(){try{var d=document,h=d.documentElement,s=sessionStorage,q=new URLSearchParams(location.search),a=q.get("app");
if(a==="superapp"||location.origin===${j(c.shell)})s.setItem("${APP_MODE_KEY}","superapp");else if(a==="web")s.removeItem("${APP_MODE_KEY}");
if(s.getItem("${APP_MODE_KEY}")!=="superapp")return;
h.classList.add("${WA_CLASS}");var lk=d.createElement("link");lk.rel="stylesheet";lk.href=${j(c.earlyCss)};lk.setAttribute("blocking","render");lk.setAttribute("data-arena-early","");d.head.appendChild(lk);h.setAttribute("data-arena-tab","chat");h.setAttribute("data-arena-nav-aware","");h.setAttribute("data-arena-rail-aware","");h.setAttribute("data-arena-shell",${j(c.shell)});
var p=location.pathname,lg=q.get("lang");
if(lg&&${j(LOCALES)}.indexOf(lg)>=0){d.cookie="lang="+lg+";path="+(location.origin===${j(c.shell)}?"/chat":"/")+";max-age=31536000;samesite=lax;secure";q.delete("lang");var qs=q.toString();location.replace(p+(qs?"?"+qs:"")+location.hash);return}
if(p==="/chat"||p==="/chat/"){location.replace("/chat/home");return}
var rm=p.indexOf("/chat/c/")===0||p.indexOf("/chat/dm/")===0;if(rm&&!matchMedia(${j(TWO_PANE)}).matches||p==="/chat/support"||p.indexOf("/chat/support/")===0){h.setAttribute("data-arena-room","");h.classList.add("${NAV_HIDE_CLASS}","${TOP_HIDE_CLASS}")}
if(p==="/chat/login"&&${c.sso ? "true" : "false"}&&!q.get("error")){location.replace("/chat/api/auth/sso/start?next="+encodeURIComponent(q.get("next")||"/chat/home"));return}
var stub=false;function load(src){var e=d.createElement("script");e.src=src;e.async=true;e.setAttribute("data-tab","chat");e.setAttribute("data-chat-base",location.origin+"/chat");e.setAttribute("data-shell",${j(c.shell)});
e.onerror=fb;e.onload=function(){if(window.arenaNav&&window.arenaNav.version>=2)return;setTimeout(function(){if(window.arenaNav&&window.arenaNav.version>=2)return;if(!h.classList.contains("has-arena-nav")&&!window.__arenaNav||!h.classList.contains("has-arena-top"))fb()},800)};d.head.appendChild(e)}
function fb(){if(stub)return;stub=true;load(${j(NAV_STUB_SRC)})}
var go=false;function start(){if(go)return;go=true;load(${j(c.navSrc)})}
if(window.__arenaHydrated)start();else{addEventListener("${HYDRATED_EVENT}",start);setTimeout(start,6000)}}catch(e){}})()`;
}
