-- #esport-call-offline (Kelvin 2 ธ.ค. 17:01): สายถึงคนที่ไม่ได้เปิดห้องแชทนั้น + สถานะออนไลน์ตรงความจริง
-- เพิ่มอย่างเดียว ไม่แก้/ลบข้อมูลเดิม

-- เห็นล่าสุด (อัปเดตตอนเปิดแชท ไม่เกินทุก 5 นาที/คน · ไม่แสดงถ้าผู้ใช้ปิด show_online)
ALTER TABLE profiles ADD COLUMN last_seen_at INTEGER;

-- สายที่กำลังเรียก (ให้หน้าอื่นในแอปเด้ง "มีสายเข้า" ได้ · อายุ ≤ 45 วิ · DO ลบเมื่อสายจบ)
CREATE TABLE call_invites (
  callee_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  room       TEXT NOT NULL,
  caller_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  call_id    TEXT NOT NULL,
  video      INTEGER NOT NULL DEFAULT 0 CHECK (video IN (0,1)),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (callee_id, room)
);
CREATE INDEX call_invites_expires ON call_invites (expires_at);
