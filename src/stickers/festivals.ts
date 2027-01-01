/**
 * #sticker-festival (issue #254): ตัวเทศกาลขึ้นบนสุดของช่องเลือก ตั้งแต่ 7 วันก่อน ถึง 1 วันหลังเทศกาล (เวลาเอเชีย/กรุงเทพฯ = UTC+7 ไม่มีเวลาออมแสง)
 * วันตามจันทรคติใส่เฉพาะที่มีประกาศทางการ ห้ามเดา · ไม่มีวันของปีนั้น = ไม่เลื่อนขึ้น (ยังเลือกได้ตามปกติ)
 */
const DAY = 86_400_000;
const LEAD = 7;
const TAIL = 1;
const S = (name: string) => `stk-3d-festival-${name}`;

/** วันที่แน่นอนทุกปี: [รหัส, เดือน, วันแรก, วันสุดท้าย] */
const FIXED: [string, number, number, number][] = [
  [S("newyear"), 1, 1, 1],
  [S("love"), 2, 14, 14],
  [S("songkran"), 4, 13, 15],
  [S("pimailao"), 4, 14, 16],
  [S("xmas"), 12, 25, 25],
];

/** วันตามจันทรคติ [รหัส, วันแรก, วันสุดท้าย] · เพิ่มปีใหม่ทุกครั้งต้องมีลิงก์แหล่งทางการ */
const LUNAR: [string, string, string][] = [
  // ตรุษจีน วันที่ 1–3 เดือน 1 · 2027: https://www.gov.hk/en/about/abouthk/holiday/2027.htm
  [S("lunar"), "2027-02-06", "2027-02-08"],
  // 2028–2030: หอดูดาวฮ่องกง https://www.hko.gov.hk/en/gts/time/conversion.htm (ตารางรายปี 2028e 2029e 2030e)
  [S("lunar"), "2028-01-26", "2028-01-28"],
  [S("lunar"), "2029-02-13", "2029-02-15"],
  [S("lunar"), "2030-02-03", "2030-02-05"],
  // ลอยกระทง (S("loykrathong")) และบุญธาตุหลวง (S("thatluang")) ปี 2027: 31 ธ.ค. 2026 ยังไม่พบประกาศทางการ → รอเติม
];

const dayNo = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY;
const parse = (s: string) => Date.parse(`${s}T00:00:00Z`) / DAY;

/** เทศกาลที่กำลังอยู่ในช่วง เรียงตามวันแรก · away = ห่างวันจริงกี่วัน (0 = วันจริง) · extra = วันที่แน่นอนที่ไม่มีสติกเกอร์ */
export function festivalSpans(now: number, extra: [string, number, number, number][] = []): { id: string; away: number }[] {
  const today = Math.floor((now + 7 * 3_600_000) / DAY);
  const year = new Date(today * DAY).getUTCFullYear();
  const spans = [
    ...[year, year + 1].flatMap((y) => [...FIXED, ...extra].map(([id, m, a, b]) => [id, dayNo(y, m, a), dayNo(y, m, b)] as const)),
    ...LUNAR.map(([id, a, b]) => [id, parse(a), parse(b)] as const),
  ];
  return spans
    .filter(([, a, b]) => today >= a - LEAD && today <= b + TAIL)
    .sort((x, y) => x[1] - y[1])
    .map(([id, a, b]) => ({ id, away: Math.max(a - today, today - b, 0) }));
}

/** รหัสสติกเกอร์เทศกาลที่กำลังอยู่ในช่วง เรียงตามวันแรกของเทศกาล */
export const festivalStickers = (now: number): string[] => festivalSpans(now).map((x) => x.id);
