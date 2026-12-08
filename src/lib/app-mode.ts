/**
 * โหมด Arena Super Apps (#arena-wa-mode · Kelvin 7 ธ.ค. 2569)
 * เปิดจาก shell app.aaiixz.com ด้วย ?app=superapp → จำใน sessionStorage (เฉพาะแท็บนั้น) + class html.wa-mode
 * ไม่มี ?app=superapp = arena.aaiixz.com แบบเดิม (Discord) ทุกอย่าง · ไม่มีลิงก์ Premium ในโหมดนี้
 */
export const APP_MODE_KEY = "arena-app";
export const WA_CLASS = "wa-mode";

/** สคริปต์ใน <head> (ก่อนวาดหน้า กันกะพริบธีม) — CSP เดิมอนุญาต inline */
export const APP_MODE_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get("app");if(q==="superapp")sessionStorage.setItem("${APP_MODE_KEY}","superapp");else if(q==="web")sessionStorage.removeItem("${APP_MODE_KEY}");if(sessionStorage.getItem("${APP_MODE_KEY}")==="superapp")document.documentElement.classList.add("${WA_CLASS}")}catch(e){}})()`;

export function isWaMode(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains(WA_CLASS);
}
