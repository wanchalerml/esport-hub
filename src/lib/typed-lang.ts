/** #stt-spoken-lang: เดาภาษาที่คนนี้ใช้จากข้อความที่พิมพ์เอง (ดูตัวอักษรอย่างเดียว · ไม่เรียก AI · ไม่เก็บ) */
export type TypedLang = "th" | "lo" | "ko" | "zh-Hans";
const SCRIPTS: [TypedLang, RegExp, number][] = [
  ["th", /[฀-๿]/g, 3],
  ["lo", /[຀-໿]/g, 3],
  ["ko", /[가-힯]/g, 2],
  ["zh-Hans", /[一-鿿]/g, 2],
];
/** ข้อความเดียว: สั้นไป ปนกันเกิน 40% หรือเป็นตัวละติน (แยกอังกฤษ/เวียดนาม/ชื่อเกมไม่ได้) = null */
export function scriptOf(text: string): TypedLang | null {
  const t = text.replace(/https?:\/\/\S+|@[a-z0-9_]+/gi, " ");
  if (/[぀-ヿ]/.test(t)) return null; // ญี่ปุ่นใช้อักษรจีนร่วม
  const letters = (t.match(/[\p{L}\p{M}]/gu) ?? []).length;
  for (const [lang, re, min] of SCRIPTS) {
    const n = (t.match(re) ?? []).length;
    if (n >= min && n >= letters * 0.6) return lang;
  }
  return null;
}
/** ใหม่สุดก่อน · ข้ามข้อความที่ไม่ชัด */
export function typedLang(newestFirst: string[]): TypedLang | null {
  for (const t of newestFirst) {
    const l = scriptOf(t);
    if (l) return l;
  }
  return null;
}
