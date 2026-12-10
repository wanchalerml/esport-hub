-- #report-problem (Kelvin 13:26): ปุ่ม "แจ้งปัญหา" ในตั้งค่า — ข้อความ + รูปหน้าจอ ≤ 3 รูป + ข้อมูลเครื่องอัตโนมัติ
-- ต่อจากตาราง feedback เดิม (0006) — เพิ่มคอลัมน์ (ไม่แก้ไฟล์เดิม)
ALTER TABLE feedback ADD COLUMN app_version TEXT;
ALTER TABLE feedback ADD COLUMN browser TEXT;
ALTER TABLE feedback ADD COLUMN os TEXT;
-- error ล่าสุด 5 ตัวของผู้แจ้ง (จาก client_errors: กลุ่ม/รหัส/เวลา/หน้า/ชนิดไฟล์ — ไม่มีเนื้อหา) เป็น JSON
ALTER TABLE feedback ADD COLUMN recent_errors TEXT;
-- รูปหน้าจอ: R2 (binding MEDIA, key report/<feedback>/<n>) ถ้ามี · ไม่มี R2 = เก็บใน D1 (data) จำกัดขนาด
-- แอดมินเท่านั้นที่เปิดดูได้ · cron ลบหลัง 90 วัน
CREATE TABLE feedback_images (
  feedback_id TEXT NOT NULL,
  n           INTEGER NOT NULL CHECK (n BETWEEN 1 AND 3),
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  r2_key      TEXT,
  data        BLOB,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (feedback_id, n)
);
CREATE INDEX feedback_images_created ON feedback_images (created_at);
