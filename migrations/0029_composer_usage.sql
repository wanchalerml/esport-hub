-- #chat-composer-plus: นับปุ่มในแผ่น + ที่ผู้ใช้กดบ่อย (ต่อบัญชี ตามทุกเครื่อง) → โชว์ 2 ปุ่มข้าง + ตอนเปิดห้อง
-- action: camera (ถ่ายรูป/คลังรูป) · file · sticker · location · ไม่เก็บเนื้อหา/พิกัด (นับครั้งเท่านั้น)
-- ถอย: ตารางใหม่ตารางเดียว · โค้ดเก่าไม่อ่าน → rollback โค้ดได้เลย · ลบทิ้งได้ด้วย DROP TABLE composer_usage
CREATE TABLE composer_usage (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  action  TEXT NOT NULL CHECK (action IN ('camera', 'file', 'sticker', 'location')),
  n       INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, action)
) WITHOUT ROWID;
