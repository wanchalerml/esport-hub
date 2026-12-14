-- #kool-voice-short J: โหมดรับเสียง auto (ค่าเริ่ม) | ptt (กดค้างแล้วพูด) · จำต่อผู้ใช้คู่กับ voice_speak (0047)
ALTER TABLE ai_assistant_prefs ADD COLUMN voice_input TEXT NOT NULL DEFAULT 'auto';
