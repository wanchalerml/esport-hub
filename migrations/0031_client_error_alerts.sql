-- #error-alert (Kelvin 13:26): รหัส error เดียวกัน > 5 ครั้งใน 10 นาที → GitHub issue (ป้าย client-error-alert) + web push แอดมิน
-- 1 แถว = 1 รหัส/วัน (กันเปิด issue ซ้ำ) · issue_number ว่าง = ยังไม่มี token/สร้างไม่สำเร็จ · notified_at = แจ้งล่าสุด (คอมเมนต์ซ้ำไม่ถี่กว่าชั่วโมงละครั้ง)
CREATE TABLE client_error_alerts (
  day TEXT NOT NULL,
  area TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  notified_at INTEGER NOT NULL,
  issue_number INTEGER,
  PRIMARY KEY (day, area, code)
);
