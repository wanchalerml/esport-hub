-- #arena-lang-vi: ภาษาที่ 6 (vi) — คอลัมน์ locale เดิมมี CHECK 5 ภาษา (0008) แก้ CHECK ใน SQLite ต้องสร้างตาราง profiles ใหม่ (เสี่ยง)
-- → เพิ่มคอลัมน์ใหม่ ui_locale (ตรวจรายชื่อภาษาในโค้ด isLocale) · locale เดิมยังเขียนต่อสำหรับ 5 ภาษาเดิม (โค้ดเก่า/ย้อนกลับได้)
ALTER TABLE profiles ADD COLUMN ui_locale TEXT CHECK (ui_locale IS NULL OR length(ui_locale) BETWEEN 2 AND 10);
UPDATE profiles SET ui_locale = locale WHERE locale IS NOT NULL;
