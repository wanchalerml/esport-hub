/**
 * #call-stay: เปลี่ยนหน้า/โหลดใหม่จากโค้ด · ปกติ = โหลดทั้งหน้าตามเดิม · ระหว่างโทร 1:1 = เปลี่ยนหน้าแบบไม่โหลดใหม่ (โหลดใหม่ = สายหลุด)
 * path ไม่ต้องมี /chat
 */
import { withBase } from "./base-path";
import { callBusy } from "./call-line";

type Router = { push(p: string): void; replace(p: string): void; refresh(): void };
let router: Router | null = null;
export function setChatRouter(r: Router | null) {
  router = r;
}
/** replace = ไม่ให้ย้อนกลับมาหน้านี้ (หน้าที่ทำงานเองทันที เช่น ลิงก์เพิ่มเพื่อน) */
export function chatGo(path: string, replace = false): void {
  if (router && callBusy()) return replace ? router.replace(path) : router.push(path);
  if (replace) return window.location.replace(withBase(path));
  window.location.href = withBase(path);
}
export function chatReload(): void {
  if (router && callBusy()) return router.refresh();
  window.location.reload();
}
