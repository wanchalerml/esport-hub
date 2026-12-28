/**
 * #chat-bottom-stick (issue #218): ผู้ใช้ "อยู่ท้ายแชท" ไหม → ข้อความใหม่/รูปโหลดเสร็จ เลื่อนตามเฉพาะตอนอยู่ท้าย
 * ดูจากทิศที่เลื่อน ไม่ใช่ระยะห่างอย่างเดียว:
 *  - รูปขยายก่อน event scroll ของการเลื่อนลงล่างมาถึง = ห่างจากท้ายทั้งที่ผู้ใช้ไม่ได้เลื่อน → ยังตามต่อ
 *  - ผู้ใช้เลื่อนขึ้นแม้นิดเดียว (ห้องสั้นเลื่อนได้แค่ 48px) = อ่านของเก่าอยู่ → ไม่ดึงลง
 */
export interface ScrollAt {
  top: number;
  /** scrollHeight */
  full: number;
  /** clientHeight */
  view: number;
}
/** ห่างไม่เกินนี้ = อยู่ท้ายจริง (เศษพิกเซล/นิ้วสั่น) */
const END = 10;
/** เลื่อนลงมาใกล้ท้ายเท่านี้ = กลับมาตามต่อ */
const NEAR = 80;

export function stickAfter(was: boolean, last: ScrollAt, now: ScrollAt): boolean {
  const gap = now.full - now.top - now.view;
  if (gap <= END) return true;
  // เนื้อหาหดลง เบราว์เซอร์เลื่อนตามเอง (scroll anchoring) = ไม่ใช่ผู้ใช้
  const moved = now.top - last.top - Math.min(0, now.full - last.full);
  if (moved < -1) return false;
  return was || (moved > 1 && gap < NEAR);
}
