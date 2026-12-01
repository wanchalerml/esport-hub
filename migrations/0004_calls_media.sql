-- #esport-p2 โทรเสียง/วิดีโอ: มิเตอร์ข้อมูลขาออก (Realtime SFU + TURN) + การแจ้งเตือนแอดมิน
-- source: 'sfu_est' / 'turn_est' / 'p2p' = ไบต์ที่ client วัดจริงจาก WebRTC getStats แล้วรายงานผ่าน WebSocket
--         'sfu_cf' / 'turn_cf' = ยอดจริงจาก Cloudflare GraphQL Analytics (ถ้าตั้ง CF_ANALYTICS_TOKEN) · เขียนทับรายชั่วโมง
CREATE TABLE media_usage_daily (
  day    TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('sfu_est', 'turn_est', 'p2p', 'sfu_cf', 'turn_cf')),
  bytes  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
);

-- แจ้งเตือนครั้งเดียวต่อวันต่อระดับ (80 = ใกล้เพดาน, 100 = ถึงเพดาน → ปิดวิดีโอกลุ่มใหม่)
CREATE TABLE media_alerts (
  day        TEXT NOT NULL,
  level      INTEGER NOT NULL CHECK (level IN (80, 100)),
  bytes      INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day, level)
);
