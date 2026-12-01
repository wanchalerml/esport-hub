-- #esport-anim-stickers (Kelvin 2 ธ.ค. 2569 00:37): แพ็กฟรีเคลื่อนไหว 2 แพ็ก (ออกแบบเอง · scripts/make-stickers.py)
-- ไฟล์ static ใน public/stickers/{hype,vibes} (ไม่ใช้ R2 · ไม่นับคำขอ Worker) · still/<name>.svg = ภาพนิ่ง
ALTER TABLE stickers ADD COLUMN animated INTEGER NOT NULL DEFAULT 0 CHECK (animated IN (0, 1));

INSERT INTO sticker_packs (id, slug, name, is_free, is_published, created_at, source) VALUES
  ('pack-hype', 'arena-hype', 'Arena Hype', 1, 1, 1, 'static'),
  ('pack-vibes', 'vibes', 'Vibes', 1, 1, 2, 'static');
INSERT INTO stickers (id, pack_id, name, r2_key, position, created_at, animated) VALUES
  ('stk-hype-gg', 'pack-hype', 'GG', 'stk/hype/gg.svg', 0, 1, 1),
  ('stk-hype-mvp', 'pack-hype', 'MVP', 'stk/hype/mvp.svg', 1, 1, 1),
  ('stk-hype-clutch', 'pack-hype', 'Clutch', 'stk/hype/clutch.svg', 2, 1, 1),
  ('stk-hype-letsgo', 'pack-hype', 'Let''s go', 'stk/hype/letsgo.svg', 3, 1, 1),
  ('stk-hype-combo', 'pack-hype', 'Combo x3', 'stk/hype/combo.svg', 4, 1, 1),
  ('stk-hype-fire', 'pack-hype', 'On fire', 'stk/hype/fire.svg', 5, 1, 1),
  ('stk-hype-ready', 'pack-hype', 'Ready?', 'stk/hype/ready.svg', 6, 1, 1),
  ('stk-hype-trophy', 'pack-hype', 'Trophy', 'stk/hype/trophy.svg', 7, 1, 1),
  ('stk-hype-lag', 'pack-hype', 'Lag', 'stk/hype/lag.svg', 8, 1, 1),
  ('stk-hype-afk', 'pack-hype', 'AFK', 'stk/hype/afk.svg', 9, 1, 1),
  ('stk-hype-dance', 'pack-hype', 'Victory dance', 'stk/hype/dance.svg', 10, 1, 1),
  ('stk-hype-rage', 'pack-hype', 'Rage', 'stk/hype/rage.svg', 11, 1, 1),
  ('stk-vibes-lol', 'pack-vibes', 'LOL', 'stk/vibes/lol.svg', 0, 1, 1),
  ('stk-vibes-love', 'pack-vibes', 'Love', 'stk/vibes/love.svg', 1, 1, 1),
  ('stk-vibes-sus', 'pack-vibes', 'Sus', 'stk/vibes/sus.svg', 2, 1, 1),
  ('stk-vibes-dead', 'pack-vibes', 'Dead', 'stk/vibes/dead.svg', 3, 1, 1),
  ('stk-vibes-wow', 'pack-vibes', 'Wow', 'stk/vibes/wow.svg', 4, 1, 1),
  ('stk-vibes-bruh', 'pack-vibes', 'Bruh', 'stk/vibes/bruh.svg', 5, 1, 1),
  ('stk-vibes-hi', 'pack-vibes', 'Hi', 'stk/vibes/hi.svg', 6, 1, 1),
  ('stk-vibes-heartbreak', 'pack-vibes', 'Heartbreak', 'stk/vibes/heartbreak.svg', 7, 1, 1),
  ('stk-vibes-clap', 'pack-vibes', 'Clap', 'stk/vibes/clap.svg', 8, 1, 1),
  ('stk-vibes-think', 'pack-vibes', 'Thinking', 'stk/vibes/think.svg', 9, 1, 1),
  ('stk-vibes-splash', 'pack-vibes', 'Splash', 'stk/vibes/splash.svg', 10, 1, 1),
  ('stk-vibes-ok', 'pack-vibes', 'OK', 'stk/vibes/ok.svg', 11, 1, 1);
