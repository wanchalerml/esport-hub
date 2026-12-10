/** #e2e-timing-fix (superapp-69): ปุ่ม ← นับหน้าในแอป — path ห้องเดียวกันที่เข้ารหัสต่างกัน = หน้าเดิม */
import { beforeEach, describe, expect, it } from "vitest";
import { popDepth, resetNavDepth, samePath, trackPath } from "../src/lib/nav-depth";

describe("nav-depth", () => {
  beforeEach(() => resetNavDepth());

  it("dm: กับ dm%3A = ห้องเดียวกัน · / ท้ายไม่นับ", () => {
    expect(samePath("/c/dm:805db27a", "/c/dm%3A805db27a")).toBe(true);
    expect(samePath("/c/channel%3Aabc", "/c/channel:abc")).toBe(true);
    expect(samePath("/home/", "/home")).toBe(true);
    expect(samePath("/c/dm:a", "/c/dm:b")).toBe(false);
    expect(samePath("/c/%E0%B8", "/c/%E0%B8")).toBe(true); // ถอดรหัสไม่ได้ = เทียบตรง ไม่พัง
  });

  it("เปิดห้องตรง แล้ว path เปลี่ยนแค่การเข้ารหัส → ← ไม่ย้อนประวัติ (ไปหน้าแม่ด้วยลิงก์)", () => {
    trackPath("/c/dm:805db27a");
    trackPath("/c/dm%3A805db27a");
    expect(popDepth()).toBe(false);
  });

  it("มาจากหน้าในแอปจริง → ← ย้อนประวัติ 1 ครั้ง", () => {
    trackPath("/home");
    trackPath("/c/dm%3A805db27a");
    trackPath("/c/dm:805db27a");
    expect(popDepth()).toBe(true);
    expect(popDepth()).toBe(false);
  });
});
