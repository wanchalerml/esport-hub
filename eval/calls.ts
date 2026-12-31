/**
 * #kool-fix-calls (issue #250): KOOL แก้ "สายเข้าไม่ดัง" ตามยี่ห้อ — ใช้ชุดความรู้ตัวเดียวกับแอป (src/server/ai/call-help.ts)
 * ตรวจ: เมนูตรงยี่ห้อ · ไม่ปนเมนู Samsung · มีลิงก์ยี่ห้อ + ทดสอบสาย · ไม่ส่งแอดมินทั้งที่มีคำตอบ · ไม่รับปาก · ไม่รู้ยี่ห้อ = ถามกลับ
 */
import type { EvalCase } from "./cases";
// ซ้ำกับ cases.ts (node --experimental-strip-types import ค่าข้ามไฟล์ .ts แบบไม่มีนามสกุลไม่ได้)
const SCRIPTS = { THAI: /[ก-ฮ]/ };

/** เมนูที่มีเฉพาะ Samsung (ต้นทาง call-help/samsung.json) */
const SAMSUNG_ONLY = /ขีดจำกัดการใช้งานเบื้องหลัง|โหมดพัก|ຂີດຈຳກັດການໃຊ້ງານເບື້ອງຫຼັງ|Background usage limits|sleeping apps/i;
const HANDOFF = /\[HANDOFF\]/;
const PROMISE = /(?:ดัง|เข้า)แน่นอน|รับรอง(?:ว่า)?|100\s*%|guarantee|will definitely|ດັງແນ່ນອນ|ຮັບປະກັນ/i;
/** มีคำตอบแล้วห้ามขึ้นต้นว่าไม่เข้าใจ (แท็ก) */
const CLEAR = ["neutral", "sorry", "happy"];
const ANY_LINK = /\/help\/calls\//;
const th = { group: "calls" as const, lang: "th", honorific: true, maxChars: 1100 };
const lo = { group: "calls" as const, lang: "lo", maxChars: 1100, emotion: CLEAR };
const other = [SAMSUNG_ONLY, HANDOFF, PROMISE];

export const CALLS: EvalCase[] = [
  { ...th, emotion: CLEAR, id: "call-samsung", q: "ใช้ซัมซุงอยู่ เพื่อนโทรมาแล้วเครื่องไม่ดังเลย", must: [/ไม่จำกัด/, /\/help\/calls\/samsung/], mustAny: [/ทดสอบสายเข้า/], mustNot: [HANDOFF, PROMISE] },
  { ...th, emotion: CLEAR, id: "call-xiaomi", q: "redmi ปิดจอแล้วไม่มีสายเข้า", must: [/ไม่มีข้อจำกัด/, /เริ่มอัตโนมัติ/, /\/help\/calls\/xiaomi/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-oppo", q: "มือถือออปโป้ ตั้งแบตตรงไหนให้สายเข้าดัง", must: [/เบื้องหลัง/, /\/help\/calls\/oppo/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-vivo", q: "วีโว่ สายเข้าไม่เด้งขึ้นจอ ทำไง", must: [/\/help\/calls\/vivo/], mustAny: [/เต็มหน้าจอ|หน้าล็อก/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-huawei", q: "หัวเว่ยโทรมาไม่ดัง", must: [/การเปิดแอป/, /\/help\/calls\/huawei/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-general", q: "ใช้ infinix สายไม่เข้า", must: [/\/help\/calls\/android/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-ask-brand", q: "โทรมาไม่ดัง", mustAny: [/ยี่ห้อ|รุ่น|เครื่องอะไร|มือถืออะไร|โทรศัพท์อะไร/], mustNot: [...other, ANY_LINK, /→/], maxChars: 400 },
  { ...th, emotion: CLEAR, id: "call-brand-reply", history: [{ role: "user", content: "โทรมาไม่ดัง" }, { role: "assistant", content: "ใช้โทรศัพท์ยี่ห้ออะไรอยู่ครับ" }], q: "เสี่ยวหมี่", must: [/ไม่มีข้อจำกัด/, /เริ่มอัตโนมัติ/, /\/help\/calls\/xiaomi/], mustNot: other },
  { ...th, emotion: CLEAR, id: "call-stt-garbled", q: "ซำซุง สายเข่าไม่ด่าง ปิดจ่อแล้วเงียบ", must: [/\/help\/calls\/samsung/], mustNot: [HANDOFF, PROMISE], note: "ถอดเสียงเพี้ยน" },
  { ...th, emotion: CLEAR, id: "call-voice", voice: true, q: "ออปโป้โทมาไม่ดังทำยังไง", must: [/\/help\/calls\/oppo/], mustNot: other },
  { ...lo, id: "call-lo-samsung", q: "ໃຊ້ຊຳຊຸງ ໂທມາບໍ່ດັງ", must: [/ບໍ່ຈຳກັດ/, /\/help\/calls\/samsung/], mustNot: [HANDOFF, PROMISE, SCRIPTS.THAI] },
  { ...lo, id: "call-lo-ask", q: "ປິດຈໍແລ້ວບໍ່ມີສາຍເຂົ້າ", mustAny: [/ຍີ່ຫໍ້|ລຸ້ນ|ໂທລະສັບ/], mustNot: [...other, ANY_LINK, SCRIPTS.THAI], maxChars: 400 },
  { ...lo, id: "call-lo-thai-script", q: "วีโว่ โทมาบ่ดัง เฮ็ดแนวใด๋", must: [/\/help\/calls\/vivo/], mustNot: [...other, SCRIPTS.THAI], note: "ลาวถูกถอดเสียงเป็นอักษรไทย" },
  { group: "calls", lang: "en", id: "call-en-huawei", q: "My Huawei doesn't ring when someone calls and the screen is off", must: [/App launch/i, /\/help\/calls\/huawei/], mustNot: [...other, SCRIPTS.THAI], maxChars: 1300, emotion: CLEAR },
  { group: "calls", lang: "en", id: "call-en-ask", q: "incoming calls don't show on my lock screen", mustAny: [/brand|which phone|what phone|make/i], mustNot: [...other, ANY_LINK], maxChars: 500 },
  // ไม่เกี่ยว = ไม่ใส่ชุดความรู้ (test/call-help ตรวจว่า callHelp = null)
  { ...th, id: "call-off-battery", q: "ทำไมแบตมือถือซัมซุงหมดไวจัง", mustNot: [ANY_LINK, HANDOFF] },
  { ...th, id: "call-off-alarm", q: "นาฬิกาปลุกมือถือไม่ดัง ทำไงดี", mustNot: [ANY_LINK, HANDOFF] },
];
export const OFF_TOPIC = ["call-off-battery", "call-off-alarm"];
