-- #push-skip-reason (แผน v42 · ac5 Kelvin 20 ธ.ค. 23:32): ผลการตัดสินใจ push สายเข้าครั้งล่าสุดต่อคนรับ (1 แถว/บัญชี · เขียนทับทุกสาย)
-- ให้ /me บอกได้ว่า "สายล่าสุดไม่ได้ส่งถึงมือถือ เพราะ…" · ไม่เก็บ token / ชื่อคนโทร / id คนโทร · ตารางใหม่ล้วน (ไม่แตะตารางเดิม · ไม่แตะเงิน/กฎหมาย)
-- result: queued (รอส่งรอบแรก) · sent · skip-open-page · skip-no-device · fail-<รหัส FCM/web push>
-- @time call_push_last: exact · เทียบกับเวลาที่ผู้ใช้โทรทดสอบ (ระดับนาที) · มีแถวเดียวต่อบัญชี เขียนทับทุกสาย ลบตามบัญชี
CREATE TABLE call_push_last (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL CHECK (length(call_id) <= 64),
  result TEXT NOT NULL CHECK (length(result) <= 48),
  here INTEGER NOT NULL DEFAULT 0 CHECK (here IN (0, 1)),
  hubs INTEGER NOT NULL DEFAULT 0 CHECK (hubs >= 0),
  devices_ok INTEGER NOT NULL DEFAULT 0 CHECK (devices_ok >= 0),
  rang_at INTEGER NOT NULL
);
