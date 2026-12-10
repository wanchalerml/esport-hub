-- #avatar-fix: avatar_mode ค่าเริ่ม 'letter' (0013) แยกไม่ออกว่าผู้ใช้เลือกตัวอักษรเอง หรือไม่เคยเลือก
-- → เพิ่ม avatar_mode_set: 1 = ผู้ใช้เลือกเองแล้ว · 0 = ค่าเริ่มต้น (มีรูป Google = แสดงรูป Google)
-- add-only: ไม่แก้ 0013 · ค่าเดิม avatar_mode ไม่เปลี่ยน
ALTER TABLE profiles ADD COLUMN avatar_mode_set INTEGER NOT NULL DEFAULT 0;
-- ทางเลือก ข (Kelvin): บัญชีเดิมทุกแถว = คงที่เห็นอยู่ (letter เดิมยังเป็นตัวอักษร + แถบชวนใช้รูป Google กดข้ามได้)
-- บัญชีใหม่หลังจากนี้ avatar_mode_set = 0 → มีรูป Google = แสดงรูป Google
UPDATE profiles SET avatar_mode_set = 1;
