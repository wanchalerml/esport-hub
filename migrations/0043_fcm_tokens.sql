-- #call-push-fcm (Kelvin 15:22): แอป Android (Capacitor · com.aaiixz.arena) รับ web push ไม่ได้ → ส่ง FCM HTTP v1 คู่กัน
-- token ต่อเครื่อง (1 token = 1 เครื่อง/แอป) · ผู้ใช้ ≤ 10 เครื่อง (เก่าสุดถูกลบ) · token ตาย (UNREGISTERED/INVALID_ARGUMENT) = ลบ
-- ไม่เกี่ยวกับเงิน · ลบบัญชี = ลบตาม (CASCADE)
CREATE TABLE fcm_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE CHECK (length(token) BETWEEN 20 AND 4096),
  app         TEXT NOT NULL CHECK (length(app) <= 100),
  ver         TEXT CHECK (ver IS NULL OR length(ver) <= 40),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  last_ok_at  INTEGER
);
CREATE INDEX fcm_tokens_user ON fcm_tokens (user_id);
