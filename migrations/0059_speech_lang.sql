-- #stt-spoken-lang (issue #232 · Kelvin 29 ธ.ค. 2569): ภาษาที่พูดในข้อความเสียง แยกจากภาษาเมนู (ui_locale)
-- เพิ่มคอลัมน์อย่างเดียว ไม่แตะข้อมูลเดิม
-- speech_lang: th/en/zh-Hans/ko/lo/vi · null = อัตโนมัติ (ดูจากตัวอักษรที่พิมพ์ในห้อง → ภาษาเมนู)
ALTER TABLE profiles ADD COLUMN speech_lang TEXT;
-- spoken: 0 = พิมพ์เอง · 1 = มาจากการถอดเสียง · null = ก่อน migration นี้ (ไม่รู้) → ใช้เดาภาษาพูดเฉพาะที่พิมพ์เอง (กันผลถอดผิดภาษาย้อนมายืนยันตัวเอง)
ALTER TABLE support_messages ADD COLUMN spoken INTEGER;
