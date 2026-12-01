-- #esport-safety ชุดความปลอดภัยก่อนเบต้า (ประตู B)

-- ───────── ตัวกรอง / ลิงก์อันตราย ─────────
ALTER TABLE servers ADD COLUMN profanity_filter INTEGER NOT NULL DEFAULT 1 CHECK (profanity_filter IN (0, 1));
-- ห้อง 18+: วัยรุ่นมองไม่เห็น · ผู้ใหญ่ยืนยันก่อนเข้า
ALTER TABLE channels ADD COLUMN nsfw INTEGER NOT NULL DEFAULT 0 CHECK (nsfw IN (0, 1));
CREATE TABLE safety_words (
  word       TEXT PRIMARY KEY,
  lang       TEXT NOT NULL CHECK (lang IN ('th', 'en')),
  added_by   TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE blocked_domains (
  domain     TEXT PRIMARY KEY,
  reason     TEXT,
  added_by   TEXT,
  created_at INTEGER NOT NULL
);

-- ───────── แอดมินเซิร์ฟเวอร์: แบน / ปิดเสียงชั่วคราว / log ─────────
CREATE TABLE server_bans (
  server_id  TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  banned_by  TEXT,
  reason     TEXT CHECK (reason IS NULL OR length(reason) <= 300),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (server_id, user_id)
);
ALTER TABLE members ADD COLUMN timeout_until INTEGER;
CREATE TABLE mod_log (
  id          TEXT PRIMARY KEY,
  server_id   TEXT REFERENCES servers (id) ON DELETE CASCADE,
  actor_id    TEXT,
  action      TEXT NOT NULL CHECK (action IN ('ban', 'unban', 'timeout', 'untimeout', 'kick', 'delete_message', 'role', 'filter', 'nsfw')),
  target_user TEXT,
  target_ref  TEXT,
  reason      TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX mod_log_server_idx ON mod_log (server_id, created_at DESC);

-- ───────── ลิงก์กิลด์: nonce ใช้ได้ครั้งเดียว ─────────
CREATE TABLE guild_link_nonces (
  nonce   TEXT PRIMARY KEY,
  used_at INTEGER NOT NULL,
  exp     INTEGER NOT NULL
);

-- ───────── รูปแนบแบบ URL สุ่ม (cache ได้ สำหรับ CSAM Scanning Tool) ─────────
CREATE TABLE media_tokens (
  token      TEXT PRIMARY KEY,            -- 128-bit สุ่ม base64url
  r2_key     TEXT NOT NULL UNIQUE,
  room       TEXT NOT NULL,
  author_id  TEXT,
  created_at INTEGER NOT NULL
);

-- ───────── ข้อมูลจราจรคอมพิวเตอร์ (พ.ร.บ.คอมพิวเตอร์ ม.26) ต่อ session · แยกจากเนื้อหา · ไม่มี FK (เก็บต่อหลังลบบัญชีจนครบกำหนด) ─────────
CREATE TABLE traffic_sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  session_ref TEXT NOT NULL UNIQUE,       -- hash ของ session (ไม่ใช่ token)
  ip          TEXT,
  user_agent  TEXT,
  started_at  INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  ended_at    INTEGER
);
CREATE INDEX traffic_user_idx ON traffic_sessions (user_id, started_at);
CREATE INDEX traffic_age_idx ON traffic_sessions (last_seen_at);
ALTER TABLE app_admins ADD COLUMN is_super INTEGER NOT NULL DEFAULT 0 CHECK (is_super IN (0, 1));
CREATE TABLE admin_audit (
  id         TEXT PRIMARY KEY,
  actor_id   TEXT,
  action     TEXT NOT NULL,
  detail     TEXT,
  created_at INTEGER NOT NULL
);

-- ───────── PDPA: คำขอ export/ลบ ─────────
CREATE TABLE data_requests (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('export', 'delete')),
  created_at   INTEGER NOT NULL,
  completed_at INTEGER
);

-- ───────── ร่างกฎหมาย: การยอมรับต่อเวอร์ชัน ─────────
CREATE TABLE legal_acceptances (
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  doc         TEXT NOT NULL CHECK (doc IN ('terms', 'privacy', 'guidelines')),
  version     TEXT NOT NULL,
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, doc, version)
);

-- ───────── เบต้าปิด ─────────
CREATE TABLE beta_codes (
  code       TEXT PRIMARY KEY,
  max_uses   INTEGER NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  uses       INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  note       TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
ALTER TABLE profiles ADD COLUMN beta_code TEXT;
CREATE TABLE waitlist (
  email           TEXT PRIMARY KEY COLLATE NOCASE,
  zone            TEXT,
  consent_version TEXT NOT NULL,
  consent_at      INTEGER NOT NULL,
  created_at      INTEGER NOT NULL
);

-- ───────── แจ้งบั๊ก/ความเห็น + สรุป error ฝั่ง server ─────────
CREATE TABLE feedback (
  id         TEXT PRIMARY KEY,
  user_id    TEXT,
  kind       TEXT NOT NULL CHECK (kind IN ('bug', 'feedback')),
  message    TEXT NOT NULL CHECK (length(message) BETWEEN 3 AND 2000),
  page       TEXT,
  user_agent TEXT,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at INTEGER NOT NULL
);
CREATE TABLE error_daily (
  day          TEXT NOT NULL,
  key          TEXT NOT NULL,              -- "<method> <route> <code>"
  count        INTEGER NOT NULL DEFAULT 0,
  last_message TEXT,
  last_at      INTEGER NOT NULL,
  PRIMARY KEY (day, key)
);

-- ───────── ค่าเริ่มต้นตัวกรอง (แก้ได้ในหน้าแอดมิน) ─────────
INSERT INTO safety_words (word, lang, created_at) VALUES
  ('fuck', 'en', 0), ('shit', 'en', 0), ('bitch', 'en', 0), ('asshole', 'en', 0), ('bastard', 'en', 0), ('cunt', 'en', 0), ('motherfucker', 'en', 0), ('dick', 'en', 0),
  ('เหี้ย', 'th', 0), ('สัส', 'th', 0), ('ควย', 'th', 0), ('เย็ด', 'th', 0), ('แม่ง', 'th', 0), ('ไอ้สัตว์', 'th', 0), ('มึง', 'th', 0), ('ระยำ', 'th', 0), ('ชาติหมา', 'th', 0), ('อีดอก', 'th', 0);
INSERT INTO blocked_domains (domain, reason, created_at) VALUES
  ('grabify.link', 'ip logger', 0), ('iplogger.org', 'ip logger', 0), ('iplogger.com', 'ip logger', 0), ('2no.co', 'ip logger', 0),
  ('blasze.com', 'ip logger', 0), ('ps3cfw.com', 'ip logger', 0), ('yip.su', 'ip logger', 0), ('discord-nitro.gift', 'phishing', 0), ('steamcommunnity.com', 'phishing', 0);
