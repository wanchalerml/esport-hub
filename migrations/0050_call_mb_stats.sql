-- #call-mb-health (Kelvin 15 ธ.ค. 12:19): ตัวเลขท้ายสาย 1:1 อย่างเดียว — ไม่แตะเงิน · ไม่มี user id/ชื่อ/เบอร์/เนื้อหา/เสียง/ภาพ
-- call_key = sha256(callId) 12 ตัวแรก (นับจำนวนสายไม่ซ้ำ · ย้อนกลับเป็นสายไม่ได้) · day = วันที่เวลาไทย (ไม่เก็บเวลาแน่นอน)
-- 1 แถว/ฝั่ง/สาย (DO ตรวจว่าเป็นคู่สายที่เพิ่งจบจริง) · ลบอัตโนมัติเมื่อเกิน 90 วัน (cron)
CREATE TABLE call_mb_stats (
  id INTEGER PRIMARY KEY,
  call_key TEXT NOT NULL CHECK (length(call_key) = 12),
  side TEXT NOT NULL CHECK (side IN ('caller', 'callee')),
  day TEXT NOT NULL CHECK (length(day) = 10),
  dur_s INTEGER NOT NULL CHECK (dur_s BETWEEN 1 AND 86400),
  mb_min REAL NOT NULL CHECK (mb_min >= 0 AND mb_min <= 200),
  mode TEXT NOT NULL CHECK (mode IN ('normal', 'saver', 'saver3g')),
  net TEXT CHECK (net IS NULL OR net IN ('cellular', 'wifi')),
  route TEXT NOT NULL CHECK (route IN ('p2p', 'turn')),
  video INTEGER NOT NULL CHECK (video IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (call_key, side)
);
CREATE INDEX call_mb_stats_created ON call_mb_stats (created_at);
