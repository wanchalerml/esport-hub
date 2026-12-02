-- #esport-translate (Kelvin 2 ธ.ค. 2569 11:03): แปลข้อความในแชท — Workers AI ฟรี 10,000 neurons/วัน (ใช้ร่วมทั้งบัญชี)
-- คำแปลเก็บใน DO ของห้อง (cache ต่อข้อความ+ภาษา) · ตรงนี้เก็บแค่ตัวนับ (ไม่มีเนื้อหาข้อความ)
CREATE TABLE ai_usage_daily (
  day      TEXT PRIMARY KEY,          -- YYYY-MM-DD (UTC = รอบรีเซ็ตโควตา)
  neurons  REAL NOT NULL DEFAULT 0,   -- ประมาณการจากจำนวน token เข้า+ออก
  requests INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE translate_user_daily (
  day     TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
