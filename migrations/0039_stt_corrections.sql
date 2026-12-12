-- #stt-correct (superapp-94 · Kelvin 17:14 12 ธ.ค. 2569): เจ้าของเสียงแก้คำถอดเสียงของข้อความเสียงตัวเองได้ (คำที่แก้อยู่ใน DO ของห้อง ไม่ใช่ที่นี่)
-- เก็บ "คู่" เสียง + คำถอดเดิม + คำที่แก้ เฉพาะคนที่กดยินยอมแยก (ค่าเริ่ม = ไม่เก็บ) · ผู้เยาว์/ไม่ทราบอายุ = ไม่เก็บ · ถอน = ลบคู่ทั้งหมด
-- ไฟล์เสียงอยู่ใน R2 private (binding VOICE_REC · #arena-voice-r2) · สวิตช์ STT_PAIRS_ENABLED ปิดบน prod จน Kelvin อนุมัติข้อความยินยอม
CREATE TABLE stt_pair_consent (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  consent_version  TEXT NOT NULL,
  consented_at     INTEGER NOT NULL
);

-- 1 คู่ต่อข้อความเสียง (src_hash = sha256 ของ key ไฟล์ · ไม่เก็บ key ห้อง/ไฟล์ตรง ๆ) · แก้ซ้ำ = อัปเดตคำที่แก้ + กลับไปรอตรวจ
CREATE TABLE stt_pairs (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  src_hash         TEXT NOT NULL UNIQUE,
  lang             TEXT,
  r2_key           TEXT NOT NULL,
  mime             TEXT NOT NULL,
  bytes            INTEGER NOT NULL,
  dur_ms           INTEGER NOT NULL,
  orig             TEXT NOT NULL,
  fixed            TEXT NOT NULL,
  consent_version  TEXT NOT NULL,
  review           TEXT NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'rejected')),
  reviewed_by      TEXT,
  reviewed_at      INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  delete_after     INTEGER NOT NULL
);
CREATE INDEX stt_pairs_user ON stt_pairs (user_id);
CREATE INDEX stt_pairs_review ON stt_pairs (review, created_at);
CREATE INDEX stt_pairs_expire ON stt_pairs (delete_after);

-- คำที่ถูกแก้บ่อย (จากคู่ที่แอดมินตรวจแล้วเท่านั้น) → คำศัพท์ช่วยถอดเสียงต่อภาษา (initial_prompt ของ whisper)
CREATE TABLE stt_vocab (
  lang        TEXT NOT NULL,
  word        TEXT NOT NULL,
  n           INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (lang, word)
);
