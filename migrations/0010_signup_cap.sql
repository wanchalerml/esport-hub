-- #esport-signup-cap (1 ธ.ค. 2569): เพดานสร้างบัญชีใหม่ต่อ IP ต่อวัน (ครอบ Google/Discord OAuth + ลิงก์อีเมล)
-- เก็บเฉพาะ hash ของ IP + เวลา (ไม่ผูกกับบัญชี) · ลบเองหลัง 2 วัน (cron)
CREATE TABLE signup_ips (
  ip_hash    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX signup_ips_hash ON signup_ips (ip_hash, created_at);
