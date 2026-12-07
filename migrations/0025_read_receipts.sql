-- #arena-wa-mode ข้อ 2: สวิตช์ "แสดงว่าอ่านแล้ว" แบบ WhatsApp (ปิด = ไม่ส่งติ๊กอ่านแล้ว และไม่เห็นของคนอื่นด้วย) · ค่าเริ่มต้นเปิด = พฤติกรรมเดิม
ALTER TABLE profiles ADD COLUMN read_receipts INTEGER NOT NULL DEFAULT 1 CHECK (read_receipts IN (0, 1));
