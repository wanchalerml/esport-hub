-- #esport-voice-msg (Kelvin 2 ธ.ค. 2569 23:22 + #esport-voice-transcribe-on 23:41): ถอดเสียงเป็นข้อความ (Workers AI whisper)
-- ใช้โควตา Workers AI ฟรีร่วมกับแปลภาษา (ai_usage_daily.neurons) · ถอดเสียงได้ไม่เกิน 40% ของวัน + เพดานต่อคน
-- เพิ่มอย่างเดียว ไม่แก้/ลบข้อมูลเดิม · ไม่มีเนื้อหาเสียง/ข้อความที่นี่ (ผลถอดอยู่ใน DO ของห้อง ลบพร้อมคลิป)
ALTER TABLE ai_usage_daily ADD COLUMN stt_neurons REAL NOT NULL DEFAULT 0;
CREATE TABLE stt_user_daily (
  day     TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
