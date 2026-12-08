import { NAV_HIDE_CLASS, TOP_HIDE_CLASS, WA_CLASS } from "./app-mode";
/** เปิดอยู่บน origin ของ shell (app.aaiixz.com/chat · #arena-chat-same-origin) — head script ตั้ง data-arena-shell */
export function onShellOrigin(): boolean {
  return typeof document !== "undefined" && document.documentElement.getAttribute("data-arena-shell") === location.origin;
}

export function isWaMode(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains(WA_CLASS);
}


/** ห้องแชท/จอสาย: ซ่อนแถบล่าง + หัวบนของ shell (สัญญา nav.js v2: arena-nav-hide + arena-top-hide แยกกัน) · คืนฟังก์ชันคืนค่าเดิม (นับซ้อนได้ เช่น ห้อง + สายเข้า) */
let hideCount = 0;
export function hideArenaNav(): () => void {
  if (typeof document === "undefined") return () => {};
  hideCount++;
  document.documentElement.classList.add(NAV_HIDE_CLASS, TOP_HIDE_CLASS);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    hideCount = Math.max(0, hideCount - 1);
    if (hideCount === 0) document.documentElement.classList.remove(NAV_HIDE_CLASS, TOP_HIDE_CLASS);
  };
}

/** #responsive-fix-chat ③: head script ซ่อนหัว/แถบไว้ก่อนในห้องแชท · หลัง hydrate ถ้าไม่มีใครขอซ่อนจริง = คืนค่า */
export function releaseEarlyHide(): void {
  if (typeof document !== "undefined" && hideCount === 0) document.documentElement.classList.remove(NAV_HIDE_CLASS, TOP_HIDE_CLASS);
}
