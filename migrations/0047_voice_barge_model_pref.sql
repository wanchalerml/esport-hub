-- #kool-voice-short D–H (ไม่แตะเงิน/Premium · add-only)
-- F: คำถามที่ถูกแทรกกลางคำตอบ (ไม่มีคำตอบ AI ผูก) → ติดป้ายให้ AI รู้บริบท
ALTER TABLE support_messages ADD COLUMN interrupted INTEGER NOT NULL DEFAULT 0;
-- H: โหมดเสียงพูดต่อผู้ใช้ 'short' (ค่าเริ่ม) | 'full'
ALTER TABLE ai_assistant_prefs ADD COLUMN voice_speak TEXT NOT NULL DEFAULT 'short';
-- E: ค่าใช้จ่ายแยกโมเดลรายวัน (เพดาน Sonnet ต่อวัน + การ์ด /admin) · fallbacks = ครั้งที่ตกกลับ Haiku เพราะเกินเพดาน
CREATE TABLE ai_admin_usage_model_daily (
  day TEXT NOT NULL,
  model TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0,
  cost_micro INTEGER NOT NULL DEFAULT 0,
  fallbacks INTEGER NOT NULL DEFAULT 0,
  aborted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, model)
);
