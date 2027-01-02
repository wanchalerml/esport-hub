/** ชนิดไฟล์เสียงที่เครื่องนี้อัดได้ ("" = อัดไม่ได้) · ใช้ทั้งข้อความเสียงและบันทึกเสียงสาย (#call-record) */
export function pickMime(): string {
  const MR = typeof MediaRecorder !== "undefined" ? MediaRecorder : null;
  if (!MR) return "";
  // #esport-voice-play-bug: AAC/MP4 ก่อน = ไฟล์ที่ iPhone/Android/คอมเล่นได้ในตัวทุกเครื่อง (Chrome 126+ และ Safari อัดได้)
  // อัด MP4 ไม่ได้ (Firefox/Chrome เก่า) = Opus เหมือนเดิม · เครื่องที่เปิด Opus ไม่ได้ ตัวเล่นถอดรหัสเองด้วย Web Audio
  // "audio/mp4" เฉย ๆ ไว้ท้าย: Chrome ที่ไม่มีตัวเข้ารหัส AAC จะใส่ Opus ใน MP4 (ไม่ใช่ไฟล์สากล) · Safari รุ่นเก่าตอบได้แค่ชื่อนี้
  for (const m of ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]) if (MR.isTypeSupported(m)) return m;
  return "";
}
