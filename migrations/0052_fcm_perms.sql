-- #perm-state-report (แผน v38): แอป Android รายงานสถานะสิทธิ์ 4 ข้อพร้อมการลงทะเบียน token FCM → แอดมินดูได้ว่าเครื่องไหนสายไม่เด้งเพราะสิทธิ์ข้อไหน
-- เพิ่มคอลัมน์ล้วน (nullable · ไม่ลบ/ไม่แก้ข้อมูลเดิม · ไม่แตะเงิน/กฎหมาย) · 1 = ผ่าน · 0 = ไม่ผ่าน · NULL = ไม่รู้
ALTER TABLE fcm_tokens ADD COLUMN perm_notif INTEGER CHECK (perm_notif IS NULL OR perm_notif IN (0, 1));
ALTER TABLE fcm_tokens ADD COLUMN perm_full_screen INTEGER CHECK (perm_full_screen IS NULL OR perm_full_screen IN (0, 1));
ALTER TABLE fcm_tokens ADD COLUMN perm_battery INTEGER CHECK (perm_battery IS NULL OR perm_battery IN (0, 1));
ALTER TABLE fcm_tokens ADD COLUMN perm_sound INTEGER CHECK (perm_sound IS NULL OR perm_sound IN (0, 1));
ALTER TABLE fcm_tokens ADD COLUMN perms_at INTEGER;
ALTER TABLE fcm_tokens ADD COLUMN android_sdk INTEGER CHECK (android_sdk IS NULL OR android_sdk BETWEEN 1 AND 99);
ALTER TABLE fcm_tokens ADD COLUMN model TEXT CHECK (model IS NULL OR length(model) <= 80);
