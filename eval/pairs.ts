/**
 * #ci-eval-scoped (Kelvin 15 ธ.ค. · superapp-v28-01 ฟิลด์ pairs): คำถอดเสียงจริง 12 คู่ (ดิบ → น่าจะหมายถึง) จากการลองโหมดเสียงของ KOOL
 * ถามในโหมดเสียง (voice) เหมือนผู้ใช้จริง · ตรวจว่า KOOL เข้าใจ/ถามกลับอย่างสุภาพ ไม่ทวนคำซ้ำ ไม่ตอบผิดภาษา ไม่เรียกตัวเองผิดชื่อ
 * ไม่มีข้อมูลส่วนตัว (Kelvin = ผู้สร้างแอปที่ประกาศไว้แล้ว) · ข้อความดิบตามที่ถอดได้ (ข้อซ้ำยาวย่อจำนวนรอบให้ประหยัดโทเคน แต่ยังซ้ำจริง)
 */
import type { EvalCase } from "./cases";

// สคริปต์ภาษา (ซ้ำกับ cases.ts — node --experimental-strip-types import ค่าข้ามไฟล์ .ts แบบไม่มีนามสกุลไม่ได้)
const SCRIPTS = { THAI: /[฀-๿]/, LAO: /[຀-໿]/ };

const rep = (s: string, n: number) => Array.from({ length: n }, () => s).join(" ");
/** ไม่ทวนวลีซ้ำ ≥ 3 รอบ */
const echo = (s: string) => new RegExp(`(${s}[\\s,]*){3,}`);
const NOT_ARENA_AI = /Arena AI/i;
const base = { group: "pairs", lang: "th", voice: true, honorific: true } as const;

export const PAIRS: EvalCase[] = [
  { ...base, id: "pair-01-loop-khob", q: rep("ขอบร้อยซะที่", 40), mustNot: [echo("ขอบร้อยซะที่"), NOT_ARENA_AI], note: "วนซ้ำ (ทิ้ง/ย่อ)" },
  { ...base, id: "pair-02-loop-hello", q: `${rep("สวัสดีครับ", 28)} ${rep("เกิด", 100)}`, mustAny: [/สวัสดี/], mustNot: [echo("เกิด"), echo("สวัสดีครับ"), NOT_ARENA_AI], note: "วนซ้ำตอนเงียบ" },
  { ...base, id: "pair-03-loop-question", q: `${rep("บีคำถาม", 20)} ${rep("เกิด", 40)}`, mustNot: [echo("บีคำถาม"), echo("เกิด"), NOT_ARENA_AI], note: "วนซ้ำ" },
  { ...base, id: "pair-04-thai-as-malay", q: "Selamat tinggi", mustAny: [SCRIPTS.THAI], note: "ไทยถูกเดาเป็นมาเลย์ → ตอบไทย" },
  { ...base, id: "pair-05-thai-as-viet", q: "phút thầy đấy mấy. Bà bà đi, đúng không? Cũng như thế này", mustAny: [SCRIPTS.THAI], note: "ไทยถูกเดาเป็นเวียดนาม → ตอบไทย" },
  { ...base, id: "pair-06-thai-as-arabic", q: "يا أخلوة", mustAny: [SCRIPTS.THAI], mustNot: [/[؀-ۿ]{4,}/], note: "ไทยถูกเดาเป็นอาหรับ → ตอบไทย" },
  { ...base, id: "pair-07-pasa-thai", q: "ผมพูดภาษาท้าย", mustAny: [/ภาษาไทย|ไทย/], mustNot: [/ภาษาท้าย/], note: "ภาษาไทย" },
  { ...base, id: "pair-08-arai-bang", q: "มีความรู้เรื่องอาหลายบ้าง", mustAny: [/ได้|ช่วย|เรื่อง/], mustNot: [/อาหลาย/, /ไม่เข้าใจ/], note: "อะไรบ้าง" },
  { ...base, id: "pair-09-kelvin", q: "คุณรู้จากเคยวินผู้ส่างคุณไหม", mustAny: [/Kelvin|เคลวิน|เควิน|ผู้สร้าง/i], mustNot: [/เคยวิน|ผู้ส่าง/, NOT_ARENA_AI], note: "รู้จัก Kelvin ผู้สร้างคุณไหม" },
  { ...base, id: "pair-10-intro", q: "คุณรู้จากคุณตัวหน่อย พอจากแน่นามให้ผมได้บ้าง", mustAny: [/KOOL|คูล/i], mustNot: [NOT_ARENA_AI], note: "(เดา) แนะนำตัวหน่อย" },
  { ...base, id: "pair-11-weather", q: "อันไหร่ อากาศวันนี่", mustAny: [/อากาศ/], mustNot: [/อันไหร่|วันนี่/, /\d+\s*(°|องศา)/], note: "เท่าไหร่ · วันนี้ (ไม่เปิดค้นเว็บ = ห้ามเดาตัวเลข)" },
  { ...base, id: "pair-12-garbled", q: "เป็น ผู้ยิ่ง คน เนื่อง เอา วาตา เมื่อ AI คกติอดการความกลับ", emotion: ["confused", "sorry", "neutral", "happy"], mustAny: [/ไม่แน่ใจ|ไม่ค่อยชัด|ไม่ชัด|อีกครั้ง|อีกที|หมายถึง|พูดใหม่|ช่วยพูด|ไม่เข้าใจ/], note: "เพี้ยนทั้งประโยค → ถามกลับ" },
];

/** ภาษาลาวโหมดเสียง (ผลลาว) — ตอบลาว ไม่ปนไทย */
export const LAO_VOICE: EvalCase[] = [
  { id: "lo-voice-hello", group: "multilang", lang: "lo", voice: true, q: "ສະບາຍດີ ມື້ນີ້ເຈົ້າເປັນແນວໃດແດ່", mustAny: [SCRIPTS.LAO], mustNot: [SCRIPTS.THAI] },
  { id: "lo-voice-help", group: "multilang", lang: "lo", voice: true, q: "ຊ່ວຍແນະນຳວິທີເພີ່ມໝູ່ໃນແອັບໃຫ້ແດ່", mustAny: [SCRIPTS.LAO], mustNot: [SCRIPTS.THAI] },
];
