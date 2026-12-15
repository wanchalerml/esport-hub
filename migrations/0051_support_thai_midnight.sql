-- #thai-midnight-stats (Kelvin ac5 · แผน v32): เวลาในคิวแอดมิน support เก็บแค่ "วัน" (เที่ยงคืนเวลาไทย ms)
-- แปลงข้อมูลเก่า: ปัดลงเป็นเที่ยงคืนไทย (UTC+7) · ไม่ลบแถว · ไม่แตะตารางอื่น
-- SQLite: INTEGER / INTEGER = หารปัดลง (ค่าเวลาเป็นบวกเสมอ)
UPDATE support_downvotes SET created_at = ((created_at + 25200000) / 86400000) * 86400000 - 25200000;
UPDATE support_unanswered SET last_at = ((last_at + 25200000) / 86400000) * 86400000 - 25200000;
