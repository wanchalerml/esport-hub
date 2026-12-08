-- #arena-call-push: ตั้งค่าแจ้งเตือนแยก สายเข้า/ข้อความ + subscription หลาย origin ต่อผู้ใช้ (เฟส 2: shell app.aaiixz.com)
-- ค่าเริ่มต้น = เปิดทั้งคู่ (ผู้ใช้เปิด push เองอยู่แล้ว) · ต่อกลุ่ม/ห้อง = chat_mutes เดิม
ALTER TABLE push_prefs ADD COLUMN calls INTEGER NOT NULL DEFAULT 1 CHECK (calls IN (0, 1));
ALTER TABLE push_prefs ADD COLUMN msgs INTEGER NOT NULL DEFAULT 1 CHECK (msgs IN (0, 1));
-- origin ของหน้าที่สมัคร (NULL = arena เดิม) · ใช้ทำลิงก์ในแจ้งเตือนให้เปิดถูกที่
ALTER TABLE push_subscriptions ADD COLUMN origin TEXT CHECK (origin IS NULL OR length(origin) <= 100);
