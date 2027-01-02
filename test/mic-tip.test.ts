import { describe, expect, it } from "vitest";
import { MIC_TIP_MAX, MIC_TIP_MS, micBroken, micTipStart, micTipStep } from "../src/lib/mic-tip";

/** #mic-quiet-tip (issue #293) */
const t = { readyState: "live", muted: false, enabled: true };
const run = (marks: [number, boolean | null][]) => marks.reduce((s, [at, b]) => micTipStep(s, b, at), micTipStart());

describe("#mic-quiet-tip", () => {
  it("เสียเอง = ended/muted · ผู้ใช้ปิดไมค์เอง ไมค์ปกติ (แม้ไม่ได้พูด) ไม่มีไมค์ = ไม่ใช่", () => {
    expect(micBroken({ ...t, readyState: "ended" })).toBe(true);
    expect(micBroken({ ...t, muted: true })).toBe(true);
    expect(micBroken({ ...t, muted: true, enabled: false })).toBe(false);
    expect(micBroken(t)).toBe(false);
    expect(micBroken(undefined)).toBe(false);
  });
  it("ต้องเสียต่อเนื่องเกิน 5 วิ · กลับมาก่อน/หน้าซ่อนอยู่ = จับเวลาใหม่", () => {
    expect(run([[1000, true], [1000 + MIC_TIP_MS - 1, true]]).open).toBe(false);
    expect(run([[1000, true], [1000 + MIC_TIP_MS, true]]).open).toBe(true);
    expect(run([[1000, true], [5000, false], [5500, true], [9000, true]]).open).toBe(false);
    expect(run([[1000, true], [3000, null], [60_000, true], [62_000, true]]).open).toBe(false);
  });
  it("เสียงกลับ = หายเอง · ขึ้นไม่เกิน 2 ครั้งต่อสาย · ปิดเองแล้วไม่ขึ้นซ้ำจากอาการเดิม", () => {
    let s = micTipStart();
    for (let i = 0; i < MIC_TIP_MAX + 2; i++) {
      s = micTipStep(s, true, 1 + i * 20_000);
      s = micTipStep(s, true, 1 + i * 20_000 + MIC_TIP_MS);
      expect(s.open).toBe(i < MIC_TIP_MAX);
      s = micTipStep(s, false, 1 + i * 20_000 + 9000);
      expect(s.open).toBe(false);
    }
    const closed = { ...run([[1, true], [5001, true]]), open: false, closed: true };
    expect(micTipStep(closed, true, 99_000).open).toBe(false);
  });
});
