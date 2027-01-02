/**
 * #mic-quiet-tip (issue #293): ไมค์ของเราเสียเกิน 5 วิ → บอกบนจอเราว่าอีกฝั่งอาจไม่ได้ยิน
 * ใช้เฉพาะแทร็ก ended/muted โดยระบบ · ไม่ใช้เกณฑ์ "เงียบสนิท": ตัวตัดเสียงรบกวนให้ค่าใกล้ศูนย์ตอนห้องเงียบได้
 * ยังไม่ได้วัดบนมือถือจริง = แยกจากคนแค่ไม่ได้พูดไม่ได้แน่ (กติกาข้อ 3 ของ issue)
 */
export const MIC_TIP_MS = 5000;
export const MIC_TIP_MAX = 2;

/** ไมค์เสียเอง (ไม่ใช่ผู้ใช้ปิด) */
export const micBroken = (t: { readyState: string; muted: boolean; enabled: boolean } | undefined): boolean => !!t && t.enabled && (t.readyState === "ended" || t.muted);

export interface MicTipState {
  since: number;
  shows: number;
  open: boolean;
  /** ปิดข้อความเองแล้ว → ไม่ขึ้นอีกจนกว่าไมค์จะกลับมาแล้วเสียใหม่ */
  closed: boolean;
}
export const micTipStart = (): MicTipState => ({ since: 0, shows: 0, open: false, closed: false });

/** เรียกทุกครู่ระหว่างสาย · broken = null (หน้าซ่อนอยู่: ระบบพักไมค์เองได้) = เริ่มจับเวลาใหม่ ไม่ปิดข้อความที่ขึ้นอยู่ */
export function micTipStep(s: MicTipState, broken: boolean | null, now: number, after = MIC_TIP_MS): MicTipState {
  if (broken === null) return s.since ? { ...s, since: 0 } : s;
  if (!broken) return s.since || s.open || s.closed ? { ...s, since: 0, open: false, closed: false } : s;
  if (!s.since) return { ...s, since: now };
  if (s.open || s.closed || s.shows >= MIC_TIP_MAX || now - s.since < after) return s;
  return { ...s, open: true, shows: s.shows + 1 };
}
