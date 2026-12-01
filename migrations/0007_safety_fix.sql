-- #esport-safety-fix (1 ธ.ค. 2569)
-- 1) ประวัติห้องที่เคยอยู่ (ถูกเตะ/ออกเอง/ถูกแบน/ออกกลุ่ม DM) → ดาวน์โหลด/ลบข้อความเก่าได้ครบ (PDPA)
--    เก็บเฉพาะชื่อห้อง (channel:<id>/dm:<id>) + เวลาออก · ลบตามบัญชี (CASCADE)
CREATE TABLE room_history (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  room    TEXT NOT NULL CHECK (room LIKE 'channel:%' OR room LIKE 'dm:%'),
  left_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room)
) WITHOUT ROWID;

-- 2) ข้อมูลจราจร: เก็บที่จำเป็น (Kelvin "เก็บที่จำเป็นไว้ก่อน") = user id, IP, source port (ถ้ามี), เวลาเริ่ม/ล่าสุด/จบ · ตัด user agent
ALTER TABLE traffic_sessions DROP COLUMN user_agent;
ALTER TABLE traffic_sessions ADD COLUMN src_port INTEGER CHECK (src_port IS NULL OR src_port BETWEEN 0 AND 65535);

-- 3) append-only: แก้ย้อนหลังไม่ได้ · ยอมเฉพาะ last_seen_at เดินหน้า + ใส่ ended_at ครั้งเดียว
CREATE TRIGGER traffic_append_only BEFORE UPDATE ON traffic_sessions
WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.session_ref IS NOT OLD.session_ref
  OR NEW.ip IS NOT OLD.ip OR NEW.src_port IS NOT OLD.src_port OR NEW.started_at IS NOT OLD.started_at
  OR NEW.last_seen_at < OLD.last_seen_at
  OR (OLD.ended_at IS NOT NULL AND NEW.ended_at IS NOT OLD.ended_at)
BEGIN
  SELECT RAISE(ABORT, 'traffic_append_only');
END;

-- ลบได้เฉพาะแถวที่เกิน 90 วันแล้ว (เวลาจริงของฐานข้อมูล)
CREATE TRIGGER traffic_keep_90d BEFORE DELETE ON traffic_sessions
WHEN coalesce(OLD.ended_at, OLD.last_seen_at) > (CAST(strftime('%s', 'now') AS INTEGER) - 90 * 86400) * 1000
BEGIN
  SELECT RAISE(ABORT, 'traffic_retention');
END;
