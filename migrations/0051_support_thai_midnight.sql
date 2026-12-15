-- #thai-midnight-stats (Kelvin ac5 · แผน v32): เวลาในคิวแอดมิน support + ผลทดสอบสายเข้า เก็บแค่ "วัน" (เที่ยงคืนเวลาไทย ms)
-- แปลงข้อมูลเก่า: ปัดลงเป็นเที่ยงคืนไทย (UTC+7) · ไม่ลบแถว · ไม่แตะตารางอื่น
-- SQLite: INTEGER / INTEGER = หารปัดลง (ค่าเวลาเป็นบวกเสมอ)
UPDATE support_downvotes SET created_at = ((created_at + 25200000) / 86400000) * 86400000 - 25200000;
UPDATE support_unanswered SET last_at = ((last_at + 25200000) / 86400000) * 86400000 - 25200000;
-- ① test_call_results (แผน v32 ทาง ก): ring_at เป็น NOT NULL → ปัดเที่ยงคืนไทยแทน NULL · delivered_at = NULL · created_at/updated_at ปัดเที่ยงคืนไทย
-- latency_ms (ตัวเลขที่ใช้จริง) คงเดิม · UPDATE เท่านั้น ไม่ rebuild · รันซ้ำค่าไม่เปลี่ยน
UPDATE test_call_results SET
  ring_at = ((ring_at + 25200000) / 86400000) * 86400000 - 25200000,
  delivered_at = NULL,
  created_at = ((created_at + 25200000) / 86400000) * 86400000 - 25200000,
  updated_at = ((updated_at + 25200000) / 86400000) * 86400000 - 25200000;
