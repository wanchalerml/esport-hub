-- #report-dedupe (superapp-82): รวมเรื่องแจ้งปัญหาที่คล้ายกัน (หน้า + error code + คำสำคัญ)
-- group_id = รหัสเรื่องหัวกลุ่ม (หัวกลุ่มเอง = NULL) · group_manual = แอดมินรวม/แยกเอง (ระบบไม่จับเข้ากลุ่มอัตโนมัติอีก)
ALTER TABLE feedback ADD COLUMN group_id TEXT;
ALTER TABLE feedback ADD COLUMN group_manual INTEGER NOT NULL DEFAULT 0;
CREATE INDEX feedback_group ON feedback (group_id) WHERE group_id IS NOT NULL;
