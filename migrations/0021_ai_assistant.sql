-- #esport-ai-assistant (Kelvin 3 ธ.ค. 2569 08:01): "ผู้ช่วย AI" ตั้งชื่อเองได้ + ความจำเฉพาะคน (เพิ่มตารางอย่างเดียว)
-- ความจำ = บันทึกสั้นของสิ่งที่ผู้ใช้เล่า (ชื่อเรียก เกม ความชอบ งานค้าง) · ห้ามข้อมูลอ่อนไหว (ตัวกรองใน services/assistant.ts)
-- ใช้กับเจ้าของเท่านั้น · ลบบัญชี = ลบตาม (CASCADE) · ดาวน์โหลดข้อมูล PDPA รวมด้วย
CREATE TABLE ai_assistant_prefs (
  user_id            TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  name               TEXT,                      -- ชื่อผู้ช่วยที่ผู้ใช้ตั้ง (≤ 20 ตัว) · NULL = KOOL
  memory_on          INTEGER NOT NULL DEFAULT 0 CHECK (memory_on IN (0, 1)),
  memory_consent_at  INTEGER,                   -- ผู้ใหญ่กดยินยอมให้จำ (ครั้งแรก)
  updated_at         INTEGER NOT NULL
);
CREATE TABLE ai_memory (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  note        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX ai_memory_user ON ai_memory (user_id, created_at);
