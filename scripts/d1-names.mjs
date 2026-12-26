/**
 * #d1-read-apac: ชื่อ D1 ของ production/preview ที่เดียว — ci-wrangler-config.mjs (deploy) กับ d1-read.mjs (อ่านอย่างเดียว) ใช้ไฟล์นี้ร่วมกัน
 * ห้ามฮาร์ดโค้ดชื่อซ้ำที่อื่น (test/d1-names.test.ts ตรวจ) · ย้าย APAC แล้ว prod = `aaiixz-arena-apac` (move-d1 · state done ใน _d1_cutover)
 */
export const D1_PROD = "aaiixz-arena";
export const D1_PREVIEW = "esport-hub";
export const apacName = (base) => `${base}-apac`;
/** ใช้ตัว -apac เมื่อมีอยู่และ workflow "Move D1 to APAC" ตรวจครบแล้ว (cutover done) · ไม่งั้นใช้ตัวเดิม */
export const pickD1Name = (base, apacReady) => (apacReady ? apacName(base) : base);
export const baseName = (env) => (env === "preview" ? D1_PREVIEW : D1_PROD);
