-- #party-post (issue #226 · Kelvin ac5 29 ธ.ค. 2569): โพสต์ชวนเข้าตี้ · เพิ่มอย่างเดียว ไม่แตะตารางเดิม · ใช้สวิตช์ TIMELINE_ENABLED เดียวกับโพสต์
-- @time post_parties: exact · แสดงเวลาเริ่มที่คนชวนตั้งเอง + ปิดรับเอง 24 ชม. หลังเวลาเริ่ม (คิดตอนอ่าน)
CREATE TABLE post_parties (
  post_id   TEXT PRIMARY KEY REFERENCES posts (id) ON DELETE CASCADE,
  -- game = เล่นเกม · meet = ไปด้วยกัน (นัดเจอตัวจริง · ผู้ใหญ่ที่ยืนยันอายุแล้วเท่านั้น)
  kind      TEXT NOT NULL CHECK (kind IN ('game', 'meet')),
  topic     TEXT NOT NULL CHECK (length(topic) BETWEEN 1 AND 60),
  starts_at INTEGER NOT NULL,
  -- รวมคนชวน · จำนวนจริง = สมาชิกกลุ่มแชท (dm_members) ไม่เก็บรายชื่อซ้ำที่นี่
  slots     INTEGER NOT NULL CHECK (slots BETWEEN 2 AND 10),
  -- รหัสกลุ่มแชทที่จองไว้ตั้งแต่ตอนโพสต์ · กลุ่มจริงเกิดเมื่อคนแรกเข้าร่วม (จึงไม่มี FK) → กดซ้ำ/พร้อมกันไม่เกิดกลุ่มซ้ำ
  thread_id TEXT NOT NULL UNIQUE,
  closed_at INTEGER
) WITHOUT ROWID;
