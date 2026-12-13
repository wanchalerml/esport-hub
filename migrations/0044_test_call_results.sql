-- #call-push-fcm เพิ่ม 2 (Kelvin 15:49): ผลทดสอบสายเข้าจากแอป (ปุ่ม "ทดสอบสายเข้า") — ไม่แตะเงิน
-- เก็บเฉพาะรุ่นเครื่อง/เวอร์ชัน Android/เวอร์ชันแอป/สิทธิ์/เวลาถึงเครื่อง/ดังไหม · ไม่เก็บเบอร์ · IMEI · ตำแหน่ง
-- ลบอัตโนมัติเมื่อเกิน 90 วัน (cron) · ลบบัญชี = ลบตาม
CREATE TABLE test_call_results (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  call_id TEXT NOT NULL CHECK (length(call_id) <= 64),
  model TEXT CHECK (model IS NULL OR length(model) <= 80),
  android TEXT CHECK (android IS NULL OR length(android) <= 20),
  app_ver TEXT CHECK (app_ver IS NULL OR length(app_ver) <= 40),
  -- สิทธิ์: 1 = ผ่าน · 0 = ไม่ผ่าน · NULL = ไม่รู้
  perm_notify INTEGER CHECK (perm_notify IN (0, 1)),
  perm_fullscreen INTEGER CHECK (perm_fullscreen IN (0, 1)),
  perm_battery INTEGER CHECK (perm_battery IN (0, 1)),
  perm_ringtone INTEGER CHECK (perm_ringtone IN (0, 1)),
  ring_at INTEGER NOT NULL,
  delivered_at INTEGER,
  latency_ms INTEGER,
  rang INTEGER CHECK (rang IN (0, 1)),
  first_run INTEGER CHECK (first_run IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, call_id)
);
CREATE INDEX test_call_results_created ON test_call_results (created_at);
