-- #notify-contract-v2 ข้อ 6: ปุ่ม "ทดสอบแจ้งเตือน" ส่ง push ทดสอบ 1 อันต่อ subscription · เว้นอย่างน้อย 12 วิ (≈ 5 ครั้ง/นาที)
ALTER TABLE push_subscriptions ADD COLUMN last_test_at INTEGER;
