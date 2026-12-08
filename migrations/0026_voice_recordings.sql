-- #arena-voice-r2-ok (Kelvin 14:42 อนุมัติ ทาง ก): ไฟล์อัดเสียงสำหรับวัดคุณภาพผู้ช่วย AI — ไฟล์อยู่ใน R2 private (binding VOICE_REC)
-- อัดได้เฉพาะคนที่แอดมินเชิญ + ผู้อัดยอมรับ (ผู้ใหญ่เท่านั้น) · อายุเก็บตกลงตอนเชิญ (retention_days) · ครบกำหนด cron ลบไฟล์ + แถว
CREATE TABLE voice_rec_invites (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  invited_by TEXT NOT NULL,
  retention_days INTEGER NOT NULL CHECK (retention_days BETWEEN 1 AND 365),
  consent_version TEXT NOT NULL CHECK (length(consent_version) <= 40),
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  revoked_at INTEGER
);

CREATE TABLE voice_recordings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  script_id TEXT CHECK (script_id IS NULL OR length(script_id) <= 80),
  consent_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  delete_after INTEGER NOT NULL
);
CREATE INDEX voice_recordings_user ON voice_recordings (user_id, created_at);
CREATE INDEX voice_recordings_expiry ON voice_recordings (delete_after);
