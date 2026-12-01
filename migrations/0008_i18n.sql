-- #esport-i18n (1 ธ.ค. 2569): ภาษาในโปรไฟล์ + คำหยาบภาษาจีน/เกาหลี/ลาว
ALTER TABLE profiles ADD COLUMN locale TEXT CHECK (locale IS NULL OR locale IN ('th', 'en', 'zh-Hans', 'ko', 'lo'));

-- safety_words: ขยาย CHECK ของ lang (SQLite แก้ CHECK ไม่ได้ → สร้างตารางใหม่แล้วย้ายข้อมูล)
CREATE TABLE safety_words_v2 (
  word       TEXT PRIMARY KEY,
  lang       TEXT NOT NULL CHECK (lang IN ('th', 'en', 'zh', 'ko', 'lo')),
  added_by   TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO safety_words_v2 (word, lang, added_by, created_at) SELECT word, lang, added_by, created_at FROM safety_words;
DROP TABLE safety_words;
ALTER TABLE safety_words_v2 RENAME TO safety_words;

-- รายการเริ่มต้น (machine draft รอคนตรวจ · แก้ใน /admin ได้) — เลือกคำที่ไม่ชนคำปกติเมื่อจับเป็นส่วนของข้อความ
INSERT INTO safety_words (word, lang, created_at) VALUES
  ('操你妈', 'zh', 0), ('肏你妈', 'zh', 0), ('傻逼', 'zh', 0), ('煞笔', 'zh', 0), ('他妈的', 'zh', 0), ('妈逼', 'zh', 0), ('狗日的', 'zh', 0), ('王八蛋', 'zh', 0),
  ('씨발', 'ko', 0), ('시발놈', 'ko', 0), ('개새끼', 'ko', 0), ('병신', 'ko', 0), ('좆까', 'ko', 0), ('미친놈', 'ko', 0), ('엿먹어', 'ko', 0),
  ('ເຫີ້ຍ', 'lo', 0), ('ຄວຍ', 'lo', 0), ('ແມ່ເຢັດ', 'lo', 0), ('ອີ່ຫ່າ', 'lo', 0)
ON CONFLICT (word) DO NOTHING;
