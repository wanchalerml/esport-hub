-- #stt-correct-alert (superapp-101): อัตราแก้คำถอดเสียงสัปดาห์ที่จบแล้ว > 30% (ตัวอย่าง ≥ 50) → แจ้งแอดมินครั้งเดียวต่อ (สัปดาห์, ภาษา)
-- ตัวเลขอย่างเดียว ไม่มีเนื้อความ/ผู้ใช้ · ผลประเมินโมเดลฟรีเก็บเป็น JSON ตัวเลข (CER ต่อโมเดล) · ไม่สลับโมเดลเอง
CREATE TABLE stt_alerts (
  week TEXT NOT NULL,
  lang TEXT NOT NULL,
  rate REAL NOT NULL,
  sample INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  issue_number INTEGER,
  eval_json TEXT,
  eval_at INTEGER,
  PRIMARY KEY (week, lang)
);
