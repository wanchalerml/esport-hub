-- Esport Hub — D1 (SQLite) schema เฟส 0
-- ห้ามแก้ไฟล์นี้หลัง apply แล้ว → สร้าง migrations/000N_<ชื่อ>.sql ใหม่ + เพิ่ม test
-- D1 ไม่มี RLS: ทุก query ต้องผ่าน src/server/authz.ts + src/server/services/* เท่านั้น (ESLint บังคับ)
-- เวลา = integer มิลลิวินาที (UTC) · id = UUID text
-- ข้อความแชทไม่อยู่ใน D1: เก็บใน Durable Object (SQLite) 1 ตัวต่อห้อง — ดู src/realtime/chat-room.ts

-- ───────────── Auth (ทำเอง) ─────────────
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  email          TEXT UNIQUE COLLATE NOCASE,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  created_at     INTEGER NOT NULL
);

CREATE TABLE auth_accounts (
  provider            TEXT NOT NULL CHECK (provider IN ('google', 'discord')),
  provider_account_id TEXT NOT NULL,
  user_id             TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at          INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_account_id)
);
CREATE INDEX auth_accounts_user_idx ON auth_accounts (user_id);

-- เก็บเฉพาะ SHA-256 ของ token (ไม่เก็บ token จริง)
CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  csrf         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  email      TEXT NOT NULL COLLATE NOCASE,
  next_path  TEXT NOT NULL DEFAULT '/home',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX email_tokens_email_idx ON email_tokens (email, created_at);

CREATE TABLE oauth_states (
  state         TEXT PRIMARY KEY,
  provider      TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  next_path     TEXT NOT NULL DEFAULT '/home',
  expires_at    INTEGER NOT NULL
);

-- ───────────── โซนประเทศ ─────────────
CREATE TABLE country_zones (
  code    TEXT PRIMARY KEY CHECK (length(code) BETWEEN 2 AND 16),
  name_th TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort    INTEGER NOT NULL DEFAULT 100
);
INSERT INTO country_zones (code, name_th, name_en, sort) VALUES
  ('th', 'ไทย', 'Thailand', 1),
  ('vn', 'เวียดนาม', 'Vietnam', 10),
  ('id', 'อินโดนีเซีย', 'Indonesia', 11),
  ('ph', 'ฟิลิปปินส์', 'Philippines', 12),
  ('my', 'มาเลเซีย', 'Malaysia', 13),
  ('sg', 'สิงคโปร์', 'Singapore', 14),
  ('la', 'ลาว', 'Laos', 15),
  ('kh', 'กัมพูชา', 'Cambodia', 16),
  ('mm', 'เมียนมา', 'Myanmar', 17),
  ('jp', 'ญี่ปุ่น', 'Japan', 30),
  ('kr', 'เกาหลีใต้', 'South Korea', 31),
  ('tw', 'ไต้หวัน', 'Taiwan', 32),
  ('global', 'ทั่วโลก', 'Global', 99);

-- ───────────── ผู้ใช้ ─────────────
CREATE TABLE profiles (
  id                TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  username          TEXT UNIQUE COLLATE NOCASE,
  display_name      TEXT CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 40),
  avatar_url        TEXT,
  country_zone      TEXT REFERENCES country_zones (code),
  -- 'YYYY-MM-DD' ตั้งได้ครั้งเดียว · คนอื่นอ่านไม่ได้ (services ไม่เคยคืนค่านี้ให้คนอื่น)
  birth_date        TEXT,
  -- cache ตอนบันทึก · ค่าจริงคำนวณจาก birth_date ทุกครั้งที่ตรวจสิทธิ์ (authz.ageGroupOf)
  age_group         TEXT NOT NULL DEFAULT 'unknown' CHECK (age_group IN ('unknown', 'teen', 'adult')),
  -- teen-by-default: ปิดตั้งแต่แรก · teen เปิดไม่ได้
  allow_stranger_dm INTEGER NOT NULL DEFAULT 0 CHECK (allow_stranger_dm IN (0, 1)),
  -- flag ยืนยันผู้ปกครอง (ไทยอายุ < 20) — ปิดไว้ด้วย PARENTAL_CONSENT_TH_UNDER20=0
  parental_consent  TEXT NOT NULL DEFAULT 'not_required' CHECK (parental_consent IN ('not_required', 'required', 'granted')),
  onboarded_at      INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE TABLE app_admins (
  user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON blocks (blocked_id);

-- ───────────── เซิร์ฟเวอร์ ─────────────
CREATE TABLE servers (
  id              TEXT PRIMARY KEY,
  owner_id        TEXT NOT NULL REFERENCES users (id),
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
  description     TEXT CHECK (description IS NULL OR length(description) <= 500),
  icon_url        TEXT,
  country_zone    TEXT NOT NULL REFERENCES country_zones (code),
  is_discoverable INTEGER NOT NULL DEFAULT 0 CHECK (is_discoverable IN (0, 1)),
  member_count    INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX servers_discover_idx ON servers (country_zone, member_count DESC) WHERE is_discoverable = 1;

CREATE TABLE roles (
  id         TEXT PRIMARY KEY,
  server_id  TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  key        TEXT NOT NULL CHECK (key IN ('owner', 'admin', 'member')),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  color      TEXT,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (server_id, key)
);

CREATE TABLE members (
  server_id TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  nickname  TEXT CHECK (nickname IS NULL OR length(nickname) BETWEEN 1 AND 32),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (server_id, user_id)
);
CREATE INDEX members_user_idx ON members (user_id);
CREATE UNIQUE INDEX members_one_owner ON members (server_id) WHERE role = 'owner';

CREATE TRIGGER members_count_ins AFTER INSERT ON members BEGIN
  UPDATE servers SET member_count = member_count + 1 WHERE id = NEW.server_id;
END;
CREATE TRIGGER members_count_del AFTER DELETE ON members BEGIN
  UPDATE servers SET member_count = max(member_count - 1, 0) WHERE id = OLD.server_id;
END;

CREATE TABLE channels (
  id              TEXT PRIMARY KEY,
  server_id       TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 32 AND instr(name, ' ') = 0),
  kind            TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text')),
  topic           TEXT CHECK (topic IS NULL OR length(topic) <= 300),
  position        INTEGER NOT NULL DEFAULT 0,
  -- อัปเดตโดย Durable Object (หน่วงรวบ ≤ 1 ครั้ง/15 วินาที) ใช้คำนวณ "ยังไม่อ่าน"
  last_message_at INTEGER,
  created_at      INTEGER NOT NULL
);
CREATE INDEX channels_server_idx ON channels (server_id, position);

CREATE TABLE invites (
  code       TEXT PRIMARY KEY,
  server_id  TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  max_uses   INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses       INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX invites_server_idx ON invites (server_id);

-- ───────────── DM ─────────────
CREATE TABLE dm_threads (
  id              TEXT PRIMARY KEY,
  is_group        INTEGER NOT NULL DEFAULT 0 CHECK (is_group IN (0, 1)),
  name            TEXT CHECK (name IS NULL OR length(name) BETWEEN 1 AND 60),
  created_by      TEXT REFERENCES users (id) ON DELETE SET NULL,
  -- กัน DM 1:1 ซ้ำ: '<id เล็ก>:<id ใหญ่>'
  pair_key        TEXT UNIQUE,
  last_message_at INTEGER,
  created_at      INTEGER NOT NULL,
  CHECK ((is_group = 1 AND pair_key IS NULL) OR (is_group = 0 AND pair_key IS NOT NULL))
);

CREATE TABLE dm_members (
  thread_id TEXT NOT NULL REFERENCES dm_threads (id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX dm_members_user_idx ON dm_members (user_id);

-- ───────────── สติกเกอร์ (ไฟล์อยู่ใน R2: stk/...) ─────────────
CREATE TABLE sticker_packs (
  id           TEXT PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  -- เฟสนี้มีแต่แพ็กฟรี (ห้ามระบบรับเงิน)
  is_free      INTEGER NOT NULL DEFAULT 1 CHECK (is_free = 1),
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  created_at   INTEGER NOT NULL
);

CREATE TABLE stickers (
  id         TEXT PRIMARY KEY,
  pack_id    TEXT NOT NULL REFERENCES sticker_packs (id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  r2_key     TEXT NOT NULL UNIQUE CHECK (r2_key LIKE 'stk/%'),
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX stickers_pack_idx ON stickers (pack_id, position);

-- ───────────── ยังไม่อ่าน ─────────────
-- room = 'channel:<id>' หรือ 'dm:<id>'
CREATE TABLE read_states (
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  room         TEXT NOT NULL,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room)
);

-- ───────────── รายงาน ─────────────
CREATE TABLE reports (
  id          TEXT PRIMARY KEY,
  reporter_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('message', 'user', 'server')),
  target_id   TEXT NOT NULL,
  -- ห้องของข้อความ (target_type = 'message')
  room        TEXT,
  reason      TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'hate', 'sexual', 'minor_safety', 'violence', 'scam', 'other')),
  details     TEXT CHECK (details IS NULL OR length(details) <= 1000),
  -- ภาพข้อความตอนรายงาน (กันลบหลักฐาน) JSON
  snapshot    TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'actioned', 'dismissed')),
  reviewed_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at INTEGER,
  review_note TEXT CHECK (review_note IS NULL OR length(review_note) <= 1000),
  created_at  INTEGER NOT NULL
);
CREATE INDEX reports_queue_idx ON reports (status, created_at);
