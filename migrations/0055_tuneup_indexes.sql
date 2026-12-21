-- #tuneup-chat-queries (#platform-tuneup Wave 1 · Kelvin ac5 21 ธ.ค.): index ให้ query ที่เคยสแกนทั้งตาราง (D1 คิดตามแถวที่อ่าน)
-- เพิ่ม index อย่างเดียว ไม่แตะข้อมูล/คอลัมน์ · เลข 0055 (0054 จองให้ #164 call_push_last)
-- cron รายชั่วโมง: ลบ session หมดอายุ (oauth.ts) · ลบ traffic_sessions ครบ 90 วัน (นิพจน์เดียวกับ cleanupTraffic)
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS traffic_end_idx ON traffic_sessions (coalesce(ended_at, last_seen_at));
-- เพดานต่อบัญชี (safety/limits.ts) ทุกครั้งที่สร้างเซิร์ฟเวอร์/ลิงก์เชิญ/โพสต์หาทีม/กลุ่ม/แจ้งปัญหา
CREATE INDEX IF NOT EXISTS servers_owner_idx ON servers (owner_id, created_at);
CREATE INDEX IF NOT EXISTS invites_creator_idx ON invites (created_by, created_at);
CREATE INDEX IF NOT EXISTS lfg_author_idx ON lfg_posts (author_id, created_at);
CREATE INDEX IF NOT EXISTS dm_threads_creator_idx ON dm_threads (created_by, created_at) WHERE created_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS feedback_user_idx ON feedback (user_id, created_at) WHERE user_id IS NOT NULL;
-- หน้าเกม (games.ts): คนในโซนที่กำลังเล่น 24 ชม. + จำนวนคนในโซน
CREATE INDEX IF NOT EXISTS profiles_zone_playing_idx ON profiles (country_zone, playing_since) WHERE playing_game_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS profiles_zone_onboarded_idx ON profiles (country_zone) WHERE onboarded_at IS NOT NULL;
-- รายการแจ้งของฉัน / ส่งออกข้อมูลของฉัน (reports.ts · privacy.ts)
CREATE INDEX IF NOT EXISTS reports_reporter_idx ON reports (reporter_id, created_at);
