-- #report-auto-close (superapp-81): PR ที่มี "Fixes report #<id>" → deploy production + smoke ผ่าน = ปิดเรื่อง + แจ้งผู้แจ้ง
-- เก็บว่าปิดจาก deploy ไหน (sha สั้น/PR) · NULL = ปิดโดยแอดมิน
ALTER TABLE feedback ADD COLUMN fixed_deploy TEXT;
