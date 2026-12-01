-- #esport-p1: สติกเกอร์ฟรีชุดแรกแบบไฟล์ static (public/stickers) ใช้ได้โดยไม่ต้องมี R2 + ตัวนับคำขอรายวัน

-- แหล่งไฟล์สติกเกอร์: 'static' = public/stickers/<key ตัด stk/> (static assets ฟรี ไม่นับคำขอ Worker) · 'r2' = R2
ALTER TABLE sticker_packs ADD COLUMN source TEXT NOT NULL DEFAULT 'r2' CHECK (source IN ('r2', 'static'));

INSERT INTO sticker_packs (id, slug, name, is_free, is_published, created_at, source)
VALUES ('pack-starter', 'starter', 'Starter', 1, 1, 0, 'static');
INSERT INTO stickers (id, pack_id, name, r2_key, position, created_at) VALUES
  ('stk-starter-gg', 'pack-starter', 'gg', 'stk/starter/gg.svg', 0, 0),
  ('stk-starter-wp', 'pack-starter', 'wp', 'stk/starter/wp.svg', 1, 0),
  ('stk-starter-lol', 'pack-starter', 'lol', 'stk/starter/lol.svg', 2, 0),
  ('stk-starter-gl', 'pack-starter', 'gl', 'stk/starter/gl.svg', 3, 0),
  ('stk-starter-hf', 'pack-starter', 'hf', 'stk/starter/hf.svg', 4, 0),
  ('stk-starter-brb', 'pack-starter', 'brb', 'stk/starter/brb.svg', 5, 0),
  ('stk-starter-ez', 'pack-starter', 'ez', 'stk/starter/ez.svg', 6, 0),
  ('stk-starter-rip', 'pack-starter', 'rip', 'stk/starter/rip.svg', 7, 0),
  ('stk-starter-lag', 'pack-starter', 'lag', 'stk/starter/lag.svg', 8, 0),
  ('stk-starter-mvp', 'pack-starter', 'mvp', 'stk/starter/mvp.svg', 9, 0),
  ('stk-starter-ty', 'pack-starter', 'ty', 'stk/starter/ty.svg', 10, 0),
  ('stk-starter-go', 'pack-starter', 'go', 'stk/starter/go.svg', 11, 0);

-- นับคำขอ Worker ต่อวัน (UTC เหมือนรอบรีเซ็ตโควตา Free) · เขียนแบบรวบ ≤ 1 ครั้ง/นาที/isolate
CREATE TABLE usage_daily (
  day      TEXT NOT NULL,
  worker   TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, worker)
);
