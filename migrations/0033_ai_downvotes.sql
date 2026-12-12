-- #ai-feedback-queue (Kelvin 10 ธ.ค. 2569): กด 👎 "ไม่ตรง" ใต้คำตอบ AI → คำถาม+คำตอบเข้าคิวใน /admin/support ให้แอดมินเติมคลัง/ปิด
-- เก็บเท่าที่จำเป็น: ข้อความคำถาม+คำตอบที่ตัดข้อมูลส่วนตัวแล้ว (อีเมล/ลิงก์/เลขยาว) · ไม่ผูก user/thread (เหมือน support_unanswered) · ลบตามระยะเก็บ AI admin (AI_ADMIN_RETENTION_DAYS) ใน cleanupSupport
-- message_id = ข้อความ AI ที่ถูกกด (กดซ้ำไม่เพิ่มแถว · เปลี่ยนเป็น 👍 = เอาออกจากคิว)
CREATE TABLE support_downvotes (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL UNIQUE,
  question    TEXT NOT NULL,
  answer      TEXT NOT NULL,
  lang        TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX support_downvotes_created ON support_downvotes (created_at);
