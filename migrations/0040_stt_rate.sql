-- #stt-correct-rate (superapp-95): ตัวเลขอย่างเดียว ต่อสัปดาห์ (จันทร์ เวลาไทย) × ภาษาเสียง — ไม่มีเนื้อความ/ผู้ใช้
-- นับได้แม้สวิตช์เก็บคู่ (STT_PAIRS_ENABLED) ปิด · ใช้เทียบก่อน/หลังเปลี่ยนโมเดลถอดเสียง
CREATE TABLE stt_weekly (
  week TEXT NOT NULL,                 -- 'YYYY-MM-DD' วันจันทร์ (Asia/Bangkok)
  lang TEXT NOT NULL,                 -- ภาษาเสียง (ui_locale ผู้อัด) · 'auto' = ให้โมเดลเดา
  voice_n INTEGER NOT NULL DEFAULT 0,       -- ข้อความเสียงที่ส่ง
  transcribed_n INTEGER NOT NULL DEFAULT 0, -- ถอดแล้ว (ครั้งแรกต่อคลิป)
  corrected_n INTEGER NOT NULL DEFAULT 0,   -- เจ้าของแก้คำถอด (ต่อคลิป · แก้กลับเท่าเดิม = ลบออก)
  hyp_chars INTEGER NOT NULL DEFAULT 0,     -- จำนวนตัวอักษรคำถอดทั้งหมด (เครื่อง)
  fix_hyp_chars INTEGER NOT NULL DEFAULT 0, -- ตัวอักษรคำถอดเดิม ของคลิปที่ถูกแก้
  fix_ref_chars INTEGER NOT NULL DEFAULT 0, -- ตัวอักษรคำที่แก้ ของคลิปที่ถูกแก้
  edit_chars INTEGER NOT NULL DEFAULT 0,    -- ระยะแก้ (Levenshtein ตัวอักษร) รวม
  PRIMARY KEY (week, lang)
);
