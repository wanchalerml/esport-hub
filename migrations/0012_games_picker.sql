-- #esport-games-picker (Kelvin 2 ธ.ค. 2569 01:36): ชื่อย่อ/ชื่อเรียกสำหรับค้นหา + เกมมือถือยอดนิยมไทย/SEA ที่ต้องมีเสมอ
-- หมวดที่ไม่ใช่เกม (Just Chatting, ASMR, Art ...) ตัดด้วยกติกาใน src/server/games/catalog-rules.ts (ไม่ลบแถว: ประวัติอันดับเดิมยังอ้างได้)
ALTER TABLE games ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';

INSERT INTO games (id, slug, name, name_key, created_at) VALUES
  ('g-hsr', 'honkaistarrail', 'Honkai: Star Rail', 'honkaistarrail', 0),
  ('g-tft', 'teamfighttactics', 'Teamfight Tactics', 'teamfighttactics', 0)
ON CONFLICT (name_key) DO NOTHING;

UPDATE games SET aliases = '["rov","aov","arena of valor","ร็อฟ"]' WHERE id = 'g-rov';
UPDATE games SET aliases = '["ff","freefire","ฟีฟาย"]' WHERE id = 'g-freefire';
UPDATE games SET aliases = '["pubgm","pubg mobile"]' WHERE id = 'g-pubgm';
UPDATE games SET aliases = '["mlbb","ml","mobile legends"]' WHERE id = 'g-mlbb';
UPDATE games SET aliases = '["cs2","csgo","cs","counter strike"]' WHERE id = 'g-cs2';
UPDATE games SET aliases = '["lol","league"]' WHERE id = 'g-lol';
UPDATE games SET aliases = '["val","valo","วาโล"]' WHERE id = 'g-valorant';
UPDATE games SET aliases = '["gi","genshin"]' WHERE id = 'g-genshin';
UPDATE games SET aliases = '["hsr","star rail"]' WHERE id = 'g-hsr';
UPDATE games SET aliases = '["tft","teamfight"]' WHERE id = 'g-tft';
UPDATE games SET aliases = '["gta","gta5","gtav"]' WHERE id = 'g-gtav';
UPDATE games SET aliases = '["dota","dota2"]' WHERE id = 'g-dota2';
UPDATE games SET aliases = '["apex"]' WHERE id = 'g-apex';
UPDATE games SET aliases = '["pubg","pubg pc","battlegrounds"]' WHERE id = 'g-pubg';
UPDATE games SET aliases = '["fn","fortnite"]' WHERE id = 'g-fortnite';
UPDATE games SET aliases = '["mc","มายคราฟ"]' WHERE id = 'g-minecraft';
UPDATE games SET aliases = '["rbx","โรบล็อกซ์"]' WHERE id = 'g-roblox';
UPDATE games SET aliases = '["naraka"]' WHERE id = 'g-naraka';
UPDATE games SET aliases = '["lumi","ลูมิวารา"]' WHERE id = 'g-lumivara';
