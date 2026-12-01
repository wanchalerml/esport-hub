-- #esport-friends (1 ธ.ค. 2569): เพื่อน + คำขอ + ลิงก์เชิญเพื่อน + รายการแชทแบบ WhatsApp
-- ไม่ใช้เบอร์โทร/สมุดรายชื่อ (PDPA + ค่า SMS)

-- เพื่อน (คู่ละแถว user_a < user_b)
CREATE TABLE friendships (
  user_a     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_b     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
) WITHOUT ROWID;
CREATE INDEX friendships_b ON friendships (user_b);

-- คำขอเป็นเพื่อน · via = ช่องทาง (search/link/server) · declined ส่งซ้ำได้หลัง 30 วัน
CREATE TABLE friend_requests (
  id         TEXT PRIMARY KEY,
  from_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  via        TEXT NOT NULL CHECK (via IN ('search', 'link', 'server')),
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  CHECK (from_id <> to_id)
);
CREATE UNIQUE INDEX friend_requests_pending ON friend_requests (from_id, to_id) WHERE status = 'pending';
CREATE INDEX friend_requests_to ON friend_requests (to_id, status);
CREATE INDEX friend_requests_from ON friend_requests (from_id, created_at);

-- ลิงก์เชิญเพื่อนส่วนตัว (หมุนใหม่/ปิดได้) · QR = ลิงก์เดียวกัน
CREATE TABLE friend_links (
  user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  enabled    INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at INTEGER NOT NULL
);

-- ใครส่งคำขอเป็นเพื่อนได้: ทุกคน / เซิร์ฟเวอร์เดียวกัน / ไม่มีใคร
ALTER TABLE profiles ADD COLUMN friend_requests_from TEXT NOT NULL DEFAULT 'everyone'
  CHECK (friend_requests_from IN ('everyone', 'same_server', 'nobody'));

-- ห้องเซิร์ฟเวอร์ที่ติดตาม (โชว์ในรายการแชท)
CREATE TABLE room_follows (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  room       TEXT NOT NULL CHECK (room LIKE 'channel:%'),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room)
) WITHOUT ROWID;

-- ข้อความล่าสุดของห้อง (DO เขียนแบบหน่วงรวบพร้อม last_message_at) · ไม่ใช่ที่เก็บข้อความ (ตัดสั้น ≤ 80 ตัว)
ALTER TABLE channels ADD COLUMN last_preview TEXT;
ALTER TABLE channels ADD COLUMN last_author TEXT;
ALTER TABLE dm_threads ADD COLUMN last_preview TEXT;
ALTER TABLE dm_threads ADD COLUMN last_author TEXT;
