-- #esport-ai-media (Kelvin 3 ธ.ค. 2569): แนบรูป/PDF/ไฟล์ข้อความให้ผู้ช่วย AI + วิดีโอคอลกับผู้ช่วย (ภาพนิ่ง 1 เฟรม/คำถาม)
-- ไฟล์เก็บใน D1 (ไม่ใช้ R2) แบ่งชิ้น ≤ 1.5 MB · ลบตามระยะเก็บแชทเดิม (AI_ADMIN_RETENTION_DAYS) · ไม่บันทึกวิดีโอ/เสียง
CREATE TABLE ai_media (
  id          TEXT PRIMARY KEY,                -- UUID v4 (122 บิตสุ่ม) = token ของ URL รูป /m/s/<id>.<ext>
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('image', 'frame', 'pdf', 'text')),
  mime        TEXT NOT NULL,
  name        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  pages       INTEGER,                         -- PDF
  used_at     INTEGER,                         -- ส่งให้ AI แล้ว (ใช้ได้ครั้งเดียว)
  created_at  INTEGER NOT NULL
);
CREATE INDEX ai_media_user ON ai_media (user_id, created_at);
CREATE INDEX ai_media_created ON ai_media (created_at);
CREATE TABLE ai_media_chunks (
  media_id  TEXT NOT NULL REFERENCES ai_media (id) ON DELETE CASCADE,
  seq       INTEGER NOT NULL,
  data      BLOB NOT NULL,
  PRIMARY KEY (media_id, seq)
);
-- แจ้งก่อนส่งรูป/ไฟล์/ภาพกล้องไป Anthropic ครั้งแรก (PDPA)
ALTER TABLE support_threads ADD COLUMN media_notice_at INTEGER;
-- ตัวนับต่อคน/วัน: รูป · PDF · ไฟล์ข้อความ · เฟรมกล้อง · วินาทีคอล
ALTER TABLE ai_admin_user_daily ADD COLUMN images INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_user_daily ADD COLUMN pdfs INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_user_daily ADD COLUMN texts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_user_daily ADD COLUMN frames INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_user_daily ADD COLUMN call_seconds INTEGER NOT NULL DEFAULT 0;
-- ค่าใช้จ่ายของคำถามที่มีไฟล์ (อยู่ในเพดาน $30 เดิม) → รายงานค่าเฉลี่ยต่อรูป/ต่อหน้า PDF
ALTER TABLE ai_admin_usage_monthly ADD COLUMN images INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN image_micro INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN frames INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN frame_micro INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN pdf_pages INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN pdf_micro INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN text_files INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN text_micro INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_admin_usage_monthly ADD COLUMN call_seconds INTEGER NOT NULL DEFAULT 0;
