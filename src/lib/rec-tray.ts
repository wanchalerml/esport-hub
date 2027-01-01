/** #call-record: ถาดไฟล์ที่อัดแล้วรอผู้ใช้เลือก — CallHost (ทุกหน้า) วาดให้ โดยไม่ต้องโหลดโค้ดของสายล่วงหน้า */
import type { ComponentType } from "react";
let Tray: ComponentType | null = null;
const subs = new Set<() => void>();
export const getTray = () => Tray;
export const subscribeTray = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn));
export function setTray(c: ComponentType | null) {
  Tray = c;
  for (const f of [...subs]) f();
}
