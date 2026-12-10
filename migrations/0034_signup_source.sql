-- #admin-user-list-plus (Kelvin อนุมัติ 00:03 11 ธ.ค. 2569): บัญชีมาจากไหน — บันทึกตอนสมัครต่อจากนี้ (add-only)
-- signup_source: invite (ลิงก์เชิญเซิร์ฟเวอร์/ลิงก์เพื่อน) · sso (Super Apps) · google · email · other · NULL = บัญชีเก่า ไม่ทราบ
-- signup_inviter: user id ของคนเชิญ (ไม่มี FK — คนเชิญลบบัญชีแล้วยังเก็บไว้ได้) · signup_ref: ?ref / utm_source (≤ 64)
-- signup_ip8: 8 ตัวแรกของ sha256("signup:"+IP) (ตัวเดียวกับ signup_ips) ไว้กรองตามแจ้งเตือนสมัครถี่ · ไม่เก็บ IP ดิบ
ALTER TABLE users ADD COLUMN signup_source TEXT CHECK (signup_source IS NULL OR signup_source IN ('invite', 'sso', 'google', 'email', 'other'));
ALTER TABLE users ADD COLUMN signup_inviter TEXT;
ALTER TABLE users ADD COLUMN signup_ref TEXT CHECK (signup_ref IS NULL OR length(signup_ref) <= 64);
ALTER TABLE users ADD COLUMN signup_ip8 TEXT CHECK (signup_ip8 IS NULL OR length(signup_ip8) = 8);
CREATE INDEX users_created_idx ON users (created_at);
CREATE INDEX users_signup_ip8_idx ON users (signup_ip8) WHERE signup_ip8 IS NOT NULL;
-- ② แจ้งเตือนแอดมินเมื่อ IP เดียวสมัครถี่ (แจ้งอย่างเดียว ไม่บล็อก) · กันซ้ำ 1 ครั้ง/IP/ชม. · cron ลบพร้อม signup_ips
CREATE TABLE signup_alerts (
  ip_hash    TEXT NOT NULL,
  hour       INTEGER NOT NULL,
  count      INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (ip_hash, hour)
);
