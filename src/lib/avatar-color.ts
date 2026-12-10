/**
 * #avatar-fix (Kelvin 21:55): สีวงกลมตัวอักษร = โทนธีม RRevX ฟ้า #22D3EE → เขียว #A3E635 (8 เฉดไล่ระหว่างกัน)
 * เฉดคงที่ต่อคนจาก seed (user id · ไม่มี = ชื่อ) · ตัวอักษร #0A1020 (contrast ≥ 9:1 ทุกเฉด · test ตรวจ ≥ 4.5)
 */
const FROM = [0x22, 0xd3, 0xee];
const TO = [0xa3, 0xe6, 0x35];
export const LETTER_SHADES = Array.from({ length: 8 }, (_, i) => {
  const t = i / 7;
  return `#${FROM.map((f, k) => Math.round(f + (TO[k] - f) * t).toString(16).padStart(2, "0")).join("")}`;
});
export const LETTER_FG = "#0A1020";
export function letterColor(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LETTER_SHADES[h % LETTER_SHADES.length];
}
