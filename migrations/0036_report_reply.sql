-- #report-reply (superapp-80 · Kelvin 00:41 + 00:53 + 00:54 11 ธ.ค. 2569): ตอบผู้แจ้งปัญหาจากหน้าแอดมิน → เข้าแชท Arena ของเขา (ห้องผู้ช่วย/ทีม Arena)
-- ข้อความ "แก้แล้ว" มีปุ่ม [ใช้ได้แล้ว] [ยังไม่ได้] · ไม่กดใน 3 วัน = ปิดอัตโนมัติ (เหตุแยกจากผู้ใช้ยืนยัน) · ยังไม่ได้ = เปิดเรื่องกลับ + แนบรูปใหม่ได้ (add-only)
ALTER TABLE support_messages ADD COLUMN report_id TEXT;          -- ข้อความนี้ตอบเรื่องแจ้งปัญหาไหน
ALTER TABLE support_messages ADD COLUMN report_kind TEXT;        -- fixed = มีปุ่มยืนยันผล · อื่น ๆ = ข้อความธรรมดา
ALTER TABLE feedback ADD COLUMN replied_at INTEGER;              -- แอดมินตอบครั้งล่าสุด
ALTER TABLE feedback ADD COLUMN fixed_notice_at INTEGER;         -- ส่ง "แก้แล้ว" ให้ผู้แจ้งเมื่อ (เริ่มนับ 3 วัน)
-- ผลจากผู้แจ้ง: confirmed = กดใช้ได้แล้ว · auto_closed = ไม่กดใน 3 วัน · not_fixed = กดยังไม่ได้/แจ้งซ้ำหลังปิดอัตโนมัติ
ALTER TABLE feedback ADD COLUMN outcome TEXT CHECK (outcome IS NULL OR outcome IN ('confirmed', 'auto_closed', 'not_fixed'));
ALTER TABLE feedback ADD COLUMN outcome_at INTEGER;
ALTER TABLE feedback ADD COLUMN reopened_at INTEGER;              -- เปิดกลับล่าสุด (ขึ้นหน้าคิว)
CREATE INDEX feedback_fixed_notice ON feedback (fixed_notice_at) WHERE fixed_notice_at IS NOT NULL AND outcome IS NULL;
-- อาการล่าสุดหลังกด "ยังไม่ได้" (ข้อความสั้น + รูป ≤ 3) · รูปอยู่ R2 REPORTS key report/<feedback>/f/<followup>/<n> · ลบพร้อมรูปเดิมหลัง 30 วัน
CREATE TABLE feedback_followups (
  id          TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL,
  user_id     TEXT,
  note        TEXT CHECK (note IS NULL OR length(note) <= 1000),
  created_at  INTEGER NOT NULL
);
CREATE INDEX feedback_followups_fb ON feedback_followups (feedback_id, created_at);
CREATE TABLE feedback_followup_images (
  followup_id TEXT NOT NULL,
  n           INTEGER NOT NULL CHECK (n BETWEEN 1 AND 3),
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  r2_key      TEXT,
  data        BLOB,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (followup_id, n)
);
CREATE INDEX feedback_followup_images_created ON feedback_followup_images (created_at);
