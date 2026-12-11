-- #presence-status (superapp-66): จุดเขียวออนไลน์ · บัญชีเด็กค่าเริ่ม = ซ่อน
-- show_online_set = ผู้ใช้เคยเลือกเองในหน้าความเป็นส่วนตัว (0 = ยังไม่เคย → ผู้ใหญ่แสดง / ผู้เยาว์หรือไม่รู้อายุซ่อน)
ALTER TABLE profiles ADD COLUMN show_online_set INTEGER NOT NULL DEFAULT 0 CHECK (show_online_set IN (0, 1));
