-- #esport-ai-admin (+ #esport-support-ai · Kelvin 3 ธ.ค. 2569): แชท "แอดมิน AI" — สมอง Claude Haiku (KOOL brain) + แอดมินจริงรับต่อ
-- ข้อความเก็บในระบบเรา (D1) เท่านั้น · ระยะเก็บ = AI_ADMIN_RETENTION_DAYS (ค่าเริ่ม 90 · รอทนาย/Kelvin) แล้วลบด้วย cron
-- persona/คลังความรู้อยู่ใน D1 (ไม่อยู่ใน repo สาธารณะ) · ไม่เก็บอีเมล/อายุ/ชื่อจริงของผู้ใช้ในส่วนนี้
CREATE TABLE support_threads (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  -- ai = AI ตอบอยู่ · new = รอแอดมิน · open = แอดมินรับเคสแล้ว · closed = ปิดเคส (ผู้ใช้ถามใหม่ = กลับเป็น ai)
  status        TEXT NOT NULL DEFAULT 'ai' CHECK (status IN ('ai', 'new', 'open', 'closed')),
  handoff       TEXT,            -- เหตุผลส่งต่อ: user · refund · harassment · minor_safety · account · legal · self_harm · unknown · budget
  assigned_to   TEXT REFERENCES users (id) ON DELETE SET NULL,
  notice_at     INTEGER,         -- ผู้ใช้รับทราบว่าข้อความส่งไป Anthropic (ต่างประเทศ) แล้ว
  last_at       INTEGER NOT NULL,
  user_read_at  INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE INDEX support_threads_status ON support_threads (status, last_at);

CREATE TABLE support_messages (
  id          TEXT PRIMARY KEY,
  thread_id   TEXT NOT NULL REFERENCES support_threads (id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('user', 'ai', 'admin', 'system')),
  author_id   TEXT REFERENCES users (id) ON DELETE SET NULL,
  content     TEXT NOT NULL,
  emotion     TEXT,              -- happy · heart · neutral (แท็กชุดเดียวกับตาหุ่น)
  source      TEXT,              -- ai: llm · kb (ตอบจากคลังตรง ๆ) · budget (เกินงบ ตอบจากคลัง) · off (ปิดสวิตช์)
  kb_id       TEXT,              -- คำตอบอ้างคลังข้อไหน
  attachment  TEXT,              -- key ไฟล์แนบ (ระบบไฟล์เดิม)
  rating      INTEGER CHECK (rating IN (-1, 1)),
  created_at  INTEGER NOT NULL
);
CREATE INDEX support_messages_thread ON support_messages (thread_id, created_at);
CREATE INDEX support_messages_created ON support_messages (created_at);

-- คลังความรู้ (แอดมินอนุมัติเท่านั้น · ไม่เรียนจากข้อความผู้ใช้อัตโนมัติ)
CREATE TABLE support_kb (
  id          TEXT PRIMARY KEY,
  lang        TEXT NOT NULL DEFAULT 'th',
  question    TEXT NOT NULL,
  answer      TEXT NOT NULL,
  link        TEXT,              -- ลิงก์ในแอป เช่น /help#calls · /privacy
  created_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
  updated_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
-- ค้นคลังใน Worker (คลังเล็ก ≤ 500 ข้อ): ไม่ใช้ FTS5 virtual table เพราะ D1 export (ย้าย/ย้อน D1) ไม่รองรับ virtual table

-- ค่าตั้ง (persona ของแอดมิน AI · แก้ได้ในหน้า /admin/support) — เก็บใน D1 ไม่อยู่ใน repo
CREATE TABLE support_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- ตัวนับค่าใช้จ่ายจริง (จาก usage ทุกคำตอบ รวม cache) — key ร่วมกับหุ่น: Console แยกไม่ได้ ตัวนับนี้คือของแอปเท่านั้น
CREATE TABLE ai_admin_usage_monthly (
  month          TEXT PRIMARY KEY,        -- YYYY-MM (UTC)
  requests       INTEGER NOT NULL DEFAULT 0,
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0,
  cache_write    INTEGER NOT NULL DEFAULT 0,
  cache_read     INTEGER NOT NULL DEFAULT 0,
  cost_micro     INTEGER NOT NULL DEFAULT 0   -- ล้านส่วนของ USD
);
CREATE TABLE ai_admin_user_daily (
  day      TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);

-- คำถามที่ AI ตอบไม่ได้ (ให้แอดมินเติมคลัง) — เก็บเฉพาะข้อความคำถาม ไม่ผูกผู้ใช้
CREATE TABLE support_unanswered (
  id          TEXT PRIMARY KEY,
  question    TEXT NOT NULL,
  lang        TEXT,
  count       INTEGER NOT NULL DEFAULT 1,
  last_at     INTEGER NOT NULL
);
