-- #contact-card (issue #206 PR B · Kelvin ac5 28 ธ.ค. 2569): "ให้เพื่อนแชร์คอนแทคของฉัน" · ค่าเริ่ม = เปิด (1) · ปิดได้ทุกคน
-- เพิ่มคอลัมน์อย่างเดียว ไม่แตะข้อมูลเดิม
ALTER TABLE profiles ADD COLUMN contact_share INTEGER NOT NULL DEFAULT 1;
