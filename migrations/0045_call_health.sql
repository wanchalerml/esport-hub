-- #call-health (Kelvin 15:52): สถานะ issue ต่อรุ่นเครื่อง + รอบที่ทำแล้ว (รายวัน/รายสัปดาห์) — ไม่แตะเงิน · ไม่มีข้อมูลส่วนตัว
CREATE TABLE call_health_issues (
  model TEXT PRIMARY KEY CHECK (length(model) <= 80),
  issue_number INTEGER,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed')),
  opened_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER
);
-- kind: daily = วันที่ (เวลาไทย) ที่ตรวจครบแล้ว · weekly = สัปดาห์ (ISO) ที่คอมเมนต์แล้ว · issue = เลข issue #android-health
CREATE TABLE call_health_runs (
  kind TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  at INTEGER NOT NULL
);
