-- #lao-record-verify (superapp-100): หน้าอัดเสียงลาวแบบลิงก์เชิญ → คู่ที่ผู้อ่านยืนยันเข้าชุดทดสอบทันที · แอดมินสุ่มตรวจ 10%
-- ใช้ความยินยอม/สวิตช์/R2 เดียวกับ #stt-correct (stt_pair_consent · STT_PAIRS_ENABLED · VOICE_REC)
ALTER TABLE stt_pairs ADD COLUMN source TEXT NOT NULL DEFAULT 'chat'; -- chat = แก้จากข้อความเสียง · lab = หน้าอัดสคริปต์
ALTER TABLE stt_pairs ADD COLUMN script_id TEXT;                      -- lo-script-NN (lab เท่านั้น)
ALTER TABLE stt_pairs ADD COLUMN spot INTEGER NOT NULL DEFAULT 0;     -- 1 = ถูกสุ่มให้แอดมินตรวจ (lab)
CREATE INDEX idx_stt_pairs_spot ON stt_pairs (source, spot, reviewed_at);

CREATE TABLE stt_lab_invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,  -- sha256 ของ token (ไม่เก็บ token จริง · แสดงครั้งเดียวตอนสร้าง)
  label TEXT NOT NULL,              -- ชื่อเรียกภายใน (ไม่ใช่ชื่อคน เช่น "ชุด A")
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  uses INTEGER NOT NULL DEFAULT 0   -- จำนวนคู่ที่ยืนยันผ่านลิงก์นี้
);

-- เสียงที่อัดแล้วรอผู้อ่านกด ถูก/แก้คำ (ไม่ยืนยันใน 1 วัน = cron ลบทั้ง R2 + แถว)
CREATE TABLE stt_lab_drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_id TEXT NOT NULL REFERENCES stt_lab_invites(id) ON DELETE CASCADE,
  script_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  dur_ms INTEGER NOT NULL,
  orig TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_stt_lab_drafts_user ON stt_lab_drafts (user_id);
CREATE INDEX idx_stt_lab_drafts_age ON stt_lab_drafts (created_at);
