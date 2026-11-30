-- #esport-age (Kelvin ตัดสิน ง1 = ค, 1 ธ.ค. 2569)
-- โซนไทย อายุ 13–19: ต้องให้ผู้ปกครองยินยอมก่อนใช้งาน · ไม่ยินยอมใน 14 วัน → ลบบัญชี · ถอนยินยอม → ระงับทันที

-- ระงับบัญชี (เช่น ผู้ปกครองถอนความยินยอม)
ALTER TABLE profiles ADD COLUMN suspended_at INTEGER;

CREATE TABLE parental_consents (
  user_id             TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'granted', 'withdrawn')),
  parent_email        TEXT COLLATE NOCASE,
  -- SHA-256 ของ token ในลิงก์อีเมล (ไม่เก็บ token จริง)
  request_token_hash  TEXT UNIQUE,
  withdraw_token_hash TEXT UNIQUE,
  -- เวอร์ชัน + ภาษาของข้อความยินยอมที่ผู้ปกครองกด
  consent_version     TEXT,
  consent_locale      TEXT,
  -- ครบกำหนดลบบัญชีถ้ายังไม่ยินยอม (onboard + 14 วัน)
  deadline_at         INTEGER NOT NULL,
  requested_at        INTEGER,
  send_count          INTEGER NOT NULL DEFAULT 0,
  granted_at          INTEGER,
  withdrawn_at        INTEGER,
  created_at          INTEGER NOT NULL
);
CREATE INDEX parental_consents_deadline_idx ON parental_consents (status, deadline_at);
