/** #chat-bottom-stick (issue #218): กติกา "อยู่ท้ายแชท" */
import { describe, expect, it } from "vitest";
import { stickAfter } from "../src/lib/chat-stick";

const at = (top: number, full: number, view = 582) => ({ top, full, view });

describe("#chat-bottom-stick", () => {
  it("รูปขยายก่อน event scroll มาถึง (ค่าจริงจากห้องที่จอค้าง: เลื่อนถึง 153 แล้วความสูง 735 → 995) = ยังตามต่อ", () => {
    expect(stickAfter(true, at(153, 735), at(153, 995))).toBe(true);
    expect(stickAfter(true, at(0, 582), at(153, 995))).toBe(true);
  });
  it("ผู้ใช้เลื่อนขึ้น แม้ห้องสั้นเลื่อนได้แค่ 48px = ไม่ตาม · event ซ้ำที่เดิม = ไม่ตาม", () => {
    expect(stickAfter(true, at(48, 630), at(0, 630))).toBe(false);
    expect(stickAfter(false, at(0, 630), at(0, 630))).toBe(false);
    expect(stickAfter(true, at(5000, 5582), at(4000, 5582))).toBe(false);
    expect(stickAfter(false, at(4000, 5582), at(4200, 5582))).toBe(false);
  });
  it("เลื่อนขึ้นพร้อมรูปขยาย = ไม่ตาม", () => {
    expect(stickAfter(true, at(5000, 5582), at(4900, 5842))).toBe(false);
  });
  it("เลื่อนกลับลงมาใกล้ท้าย (< 80px) หรือถึงท้าย = ตามต่อ · เลย/ขาดเศษพิกเซล = ท้าย", () => {
    expect(stickAfter(false, at(4000, 5582), at(4950, 5582))).toBe(true);
    expect(stickAfter(false, at(4000, 5582), at(5000, 5582))).toBe(true);
    expect(stickAfter(true, at(5000, 5582), at(4999.5, 5582))).toBe(true);
    expect(stickAfter(true, at(5020, 5582), at(5000, 5582))).toBe(true); // เด้งกลับของ iOS
  });
  it("เนื้อหาหด/ช่องสูงขึ้น เบราว์เซอร์เลื่อนให้เอง = ไม่นับว่าผู้ใช้เลื่อนขึ้น", () => {
    expect(stickAfter(true, at(5000, 5700), at(4952, 5652))).toBe(true);
    expect(stickAfter(true, at(5000, 5582), at(4900, 5582, 682))).toBe(true);
  });
});
