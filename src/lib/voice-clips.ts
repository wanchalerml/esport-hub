/**
 * #ixzy-voice (issue #272): คลิปเสียงสำเร็จรูปของประโยคคงที่ภาษาไทย — public/ai/voice/th/<id>.mp3
 * มีไฟล์ = เล่นคลิป · ไม่มี/เล่นไม่ได้ = เสียงเบราว์เซอร์ · ข้อความต้องตรงกับ i18n ทุกตัวอักษร (แก้คำแล้วลืมอัดใหม่ = test แดง)
 * ห้ามเรียก API เสียงภายนอกจากเว็บ/แอป/Worker และห้ามใส่คีย์ (ไฟล์อัดจากข้างนอกแล้ววางเข้ามาเท่านั้น)
 */
export const CLIPS_TH = {
  hello: "สวัสดี! ถามเรื่องแอปหรือเรื่องทั่วไปได้เลย",
  filler1: "ขอเช็กข้อมูลแป๊บนะคับ",
  filler2: "รอสักครู่นะคับ ผมกำลังค้นข้อมูลให้",
  filler3: "เดี๋ยวผมหาข้อมูลให้ดูนะคับ",
  sample: "สวัสดีค้าบบ ผมน้อง AaiixZ มีอะไรให้ช่วยไหมคับ",
} as const;
export type ClipId = keyof typeof CLIPS_TH;
/** คลิปที่วางไฟล์แล้ว (เพิ่มไฟล์ = เติม id ที่นี่ · test เทียบกับไฟล์จริง) — ยังไม่มีไฟล์ */
export const CLIP_FILES: readonly ClipId[] = [];

export function clipUrl(text: string, lang: string, files: readonly string[] = CLIP_FILES): string | null {
  if (lang !== "th") return null;
  const id = (Object.keys(CLIPS_TH) as ClipId[]).find((k) => CLIPS_TH[k] === text && files.includes(k));
  return id ? `/chat/ai/voice/th/${id}.mp3` : null;
}
