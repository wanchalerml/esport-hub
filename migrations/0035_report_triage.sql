-- #admin-reports (superapp-78 · Kelvin 00:09 11 ธ.ค. 2569): เรื่องแจ้งปัญหาในหน้าแอดมิน — สถานะ ใหม่/กำลังดู/แก้แล้ว (add-only)
-- status เดิม (open/done) ยังใช้กับคิวเก่าในหน้า /admin · state ใหม่ละเอียดกว่า: fixed ⇔ status 'done'
ALTER TABLE feedback ADD COLUMN state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'reviewing', 'fixed'));
ALTER TABLE feedback ADD COLUMN state_at INTEGER;
ALTER TABLE feedback ADD COLUMN state_by TEXT;
UPDATE feedback SET state = 'fixed' WHERE status = 'done';
CREATE INDEX feedback_kind_state ON feedback (kind, state, created_at);
