/** #call-data-saver-2: ภาพนิ่ง+เงียบ → 5fps · สรุปท้ายสาย (คำนวณในเครื่อง) */
import { describe, expect, it } from "vitest";
import { callSummary, createIdleGuard, IDLE_AFTER_MS, motionScore, saverCapMbMin } from "../src/lib/call-quality-core";

describe("ภาพนิ่ง", () => {
  it("ภาพเหมือนกัน = 0 · ต่างกัน = ค่าเฉลี่ยความต่าง · ไม่มีเฟรมก่อน = ขยับ", () => {
    const a = new Uint8Array([10, 20, 30, 40]);
    expect(motionScore(a, a)).toBe(0);
    expect(motionScore(a, new Uint8Array([12, 22, 32, 42]))).toBe(2);
    expect(motionScore(null, a)).toBe(255);
    expect(motionScore(new Uint8Array(3), a)).toBe(255);
  });
});

describe("idle guard", () => {
  it("นิ่ง+เงียบครบ 20 วิ = idle · ก่อนนั้นยังไม่ลด", () => {
    const g = createIdleGuard();
    expect(g({ motion: 1, talking: false, now: 0 })).toBe(false);
    expect(g({ motion: 1, talking: false, now: IDLE_AFTER_MS - 1 })).toBe(false);
    expect(g({ motion: 1, talking: false, now: IDLE_AFTER_MS })).toBe(true);
  });
  it("พูดหรือขยับ = กลับทันที และเริ่มนับใหม่", () => {
    const g = createIdleGuard(1000);
    g({ motion: 0, talking: false, now: 0 });
    expect(g({ motion: 0, talking: false, now: 1000 })).toBe(true);
    expect(g({ motion: 0, talking: true, now: 1100 })).toBe(false);
    expect(g({ motion: 0, talking: false, now: 1200 })).toBe(false);
    expect(g({ motion: 0, talking: false, now: 2200 })).toBe(true);
    expect(g({ motion: 30, talking: false, now: 2300 })).toBe(false);
  });
  it("วัดภาพไม่ได้ = ไม่ลด", () => {
    const g = createIdleGuard(0);
    expect(g({ motion: null, talking: false, now: 5000 })).toBe(false);
  });
});

describe("สรุปท้ายสาย", () => {
  it("เพดานประหยัด: วิดีโอ ≈ 4.11 MB/นาที · เสียงล้วน ≈ 0.36", () => {
    expect(saverCapMbMin(true)).toBe(4.11);
    expect(saverCapMbMin(false)).toBe(0.36);
  });
  it("วิดีโอ 10 นาที 60 MB โหมดปกติ → ชวนเปิด ~41.1 MB", () => {
    expect(callSummary({ bytes: 60e6, ms: 600_000, video: true, saving: false })).toEqual({ mb: 60, saverMb: 41.1 });
  });
  it("ประหยัดได้น้อย (<20%) = ไม่ชวน · เปิดประหยัดอยู่ = บอกแค่ X", () => {
    expect(callSummary({ bytes: 7.1e6, ms: 120_000, video: true, saving: false })).toEqual({ mb: 7.1, saverMb: null });
    expect(callSummary({ bytes: 7.1e6, ms: 120_000, video: true, saving: true })).toEqual({ mb: 7.1, saverMb: null });
  });
  it("สายสั้น/ใช้น้อย = ไม่โชว์", () => {
    expect(callSummary({ bytes: 5e6, ms: 20_000, video: true, saving: false })).toBeNull();
    expect(callSummary({ bytes: 0.3e6, ms: 120_000, video: false, saving: false })).toBeNull();
  });
});
