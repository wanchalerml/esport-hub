-- #client-error-log (Kelvin 13:21): error จากเครื่องผู้ใช้ทีละเหตุการณ์ — เก็บ 30 วันแล้ว cron ลบ
-- เก็บเฉพาะ: รหัส error · กลุ่ม (voice/file/message/call/js/other) · หน้า (path ไม่มี query/รหัสห้อง) · เวอร์ชันแอป
--            · ตระกูลเบราว์เซอร์/OS + เลขรุ่นหลัก (ไม่เก็บ UA เต็ม) · MIME/ขนาดไฟล์ · HTTP status · ตำแหน่งโค้ด (ไฟล์ chunk:บรรทัด) · เวลา
--            · user_hash = sha256 ของ user id (ไม่เก็บ id ตรง) — ห้ามเก็บเนื้อหาข้อความ/ไฟล์/เสียง/เบอร์/token/IP
CREATE TABLE client_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  day TEXT NOT NULL,
  area TEXT NOT NULL,
  code TEXT NOT NULL,
  page TEXT,
  app_version TEXT,
  browser TEXT,
  os TEXT,
  device TEXT,
  mime TEXT,
  size INTEGER,
  status INTEGER,
  src TEXT,
  user_hash TEXT NOT NULL
);
CREATE INDEX client_errors_day ON client_errors (day, area, code);
CREATE INDEX client_errors_user ON client_errors (user_hash, at);
CREATE INDEX client_errors_at ON client_errors (at);
