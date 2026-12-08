import { NAV_HIDE_CLASS, WA_CLASS } from "./app-mode";
export function isWaMode(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains(WA_CLASS);
}


/** ห้องแชท/จอสาย: ซ่อนแถบล่างของ shell (สัญญา #arena-nav) · คืนฟังก์ชันคืนค่าเดิม (นับซ้อนได้ เช่น ห้อง + สายเข้า) */
let hideCount = 0;
export function hideArenaNav(): () => void {
  if (typeof document === "undefined") return () => {};
  hideCount++;
  document.documentElement.classList.add(NAV_HIDE_CLASS);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    hideCount = Math.max(0, hideCount - 1);
    if (hideCount === 0) document.documentElement.classList.remove(NAV_HIDE_CLASS);
  };
}
