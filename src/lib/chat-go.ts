/**
 * #call-stay: เปลี่ยนหน้า/โหลดใหม่จากโค้ด · ปกติ = โหลดทั้งหน้าตามเดิม · ระหว่างโทร 1:1 = เปลี่ยนหน้าแบบไม่โหลดใหม่ (โหลดใหม่ = สายหลุด)
 * path ไม่ต้องมี /chat
 */
import { withBase } from "./base-path";
import { callBusy } from "./call-line";

type Router = { push(p: string): void; refresh(): void };
let router: Router | null = null;
export function setChatRouter(r: Router | null) {
  router = r;
}
export function chatGo(path: string): void {
  if (router && callBusy()) return router.push(path);
  window.location.href = withBase(path);
}
export function chatReload(): void {
  if (router && callBusy()) return router.refresh();
  window.location.reload();
}
