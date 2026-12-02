-- #esport-discordlike PR-A: Web Push (VAPID) — ไม่มีบริการเสียเงิน · ส่งรวบผ่าน DO alarm
-- endpoint/keys = ข้อมูลส่วนบุคคล (อุปกรณ์) → อยู่ในดาวน์โหลด PDPA · ลบบัญชี = CASCADE · 404/410 = ลบทิ้ง
CREATE TABLE push_subscriptions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE CHECK (length(endpoint) <= 1024),
  p256dh       TEXT NOT NULL CHECK (length(p256dh) <= 128),
  auth         TEXT NOT NULL CHECK (length(auth) <= 64),
  created_at   INTEGER NOT NULL,
  last_ok_at   INTEGER
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- ซ่อนข้อความบนจอล็อก (แสดงแค่ "มีข้อความใหม่")
CREATE TABLE push_prefs (
  user_id      TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  hide_content INTEGER NOT NULL DEFAULT 0 CHECK (hide_content IN (0, 1)),
  updated_at   INTEGER NOT NULL
);

-- ปิดเสียงต่อแชท (until NULL = ตลอด) · ห้องเซิร์ฟเวอร์ค่าเริ่มต้น = แจ้งเฉพาะ @แท็ก (ไม่ต้องมีแถว)
CREATE TABLE chat_mutes (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  room       TEXT NOT NULL,
  until      INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room)
);
