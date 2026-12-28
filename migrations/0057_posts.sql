-- #timeline T1 (issue #213 · Kelvin 28 ธ.ค. 2569 · แบบ ก "เพื่อนเท่านั้นที่เห็น"): โพสต์ข้อความ · เพิ่มอย่างเดียว ไม่แตะตารางเดิม
-- เลข 0056 = #contact-card (PR #211) · ปิดด้วย TIMELINE_ENABLED=0 จนกว่า Kelvin สั่งเปิด
-- @time posts: exact · เรียงฟีดตามเวลา + แสดง "20 นาทีที่แล้ว" · ลบจริง 7 วันหลังผู้ใช้กดลบ
CREATE TABLE posts (
  id         TEXT PRIMARY KEY,
  author_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body       TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  -- friends = เพื่อนทุกคน · only = เฉพาะคนใน post_people · except = เพื่อนทุกคนยกเว้นคนใน post_people · me = เฉพาะฉัน (ไม่มีสาธารณะ)
  audience   TEXT NOT NULL CHECK (audience IN ('friends', 'only', 'except', 'me')),
  created_at INTEGER NOT NULL,
  -- ผู้เขียน/แอดมินลบ = ไม่มีใครเห็นทันที · cron ลบแถวจริงเมื่อครบ 7 วัน
  deleted_at INTEGER
);
-- ฟีด: เพื่อนแต่ละคน × ช่วงเวลา อ่านจาก index อย่างเดียว · ใช้กับเพดานโพสต์ต่อวัน (นับที่ลบแล้วด้วย) และลบบัญชี
CREATE INDEX posts_feed ON posts (author_id, created_at, id, audience, deleted_at);
CREATE INDEX posts_deleted ON posts (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE post_people (
  post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
) WITHOUT ROWID;
CREATE INDEX post_people_user ON post_people (user_id);
