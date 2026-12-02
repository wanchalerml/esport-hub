-- #esport-files (Kelvin 2 ธ.ค. 2569 15:14): แนบไฟล์ทั่วไป — เก็บใน DO ของห้อง (ไม่ใช้ R2) · ตรงนี้เก็บแค่ตัวนับ/การตั้งค่า
-- เจ้าของเซิร์ฟเวอร์ปิดแนบไฟล์ต่อห้องได้ (ค่าเริ่มต้นเปิด)
ALTER TABLE channels ADD COLUMN allow_files INTEGER NOT NULL DEFAULT 1 CHECK (allow_files IN (0, 1));
-- เพดานต่อคน/วัน
CREATE TABLE file_usage_daily (
  day     TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bytes   INTEGER NOT NULL DEFAULT 0,
  files   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
-- พื้นที่ไฟล์ทั้งบัญชี (ประมาณการ · เทียบโควตา DO SQLite ฟรี 5 GB) แถวเดียว id = 1
CREATE TABLE file_storage (
  id    INTEGER PRIMARY KEY CHECK (id = 1),
  bytes INTEGER NOT NULL DEFAULT 0,
  files INTEGER NOT NULL DEFAULT 0
);
INSERT INTO file_storage (id, bytes, files) VALUES (1, 0, 0);
