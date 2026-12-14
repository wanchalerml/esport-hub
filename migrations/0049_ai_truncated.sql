-- #kool-voice-short2 1: นับจำนวนครั้งที่คำตอบ AI ถูกตัดเพราะชน max_tokens (แยกโมเดล/วัน) · ใช้ในการ์ด /admin
ALTER TABLE ai_admin_usage_model_daily ADD COLUMN truncated INTEGER NOT NULL DEFAULT 0;
-- #kool-voice-short2 2: คำบรรยายสดใต้หุ่นในหน้าคุยเสียง (ค่าเริ่ม เปิด) · จำต่อผู้ใช้
ALTER TABLE ai_assistant_prefs ADD COLUMN voice_caption INTEGER NOT NULL DEFAULT 1;
