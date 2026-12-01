-- #esport-p3: เกมยอดนิยมต่อโซน + หาทีม (LFG) + กิลด์ Lumivara

-- ───────── แคตตาล็อกเกม ─────────
CREATE TABLE games (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND length(slug) BETWEEN 1 AND 60),
  name          TEXT NOT NULL,
  name_key      TEXT NOT NULL UNIQUE,          -- ชื่อตัวเล็กไม่มีสัญลักษณ์ ใช้จับคู่กับ Twitch/IGDB
  cover_url     TEXT,
  genres        TEXT NOT NULL DEFAULT '[]',     -- JSON array
  platforms     TEXT NOT NULL DEFAULT '[]',
  twitch_id     TEXT UNIQUE,
  igdb_id       INTEGER,
  steam_appid   INTEGER,
  -- เกมในเครือ AaiixZ: แสดงแยก ติดป้าย ไม่นับในอันดับ · affiliate_url = หน้าแรกเท่านั้น
  is_affiliate  INTEGER NOT NULL DEFAULT 0 CHECK (is_affiliate IN (0, 1)),
  affiliate_url TEXT,
  meta_fetched_at INTEGER,
  created_at    INTEGER NOT NULL
);

-- ข้อมูลภายนอก (ดึงโดย cron · หน้าเว็บอ่านจาก D1 อย่างเดียว)
CREATE TABLE game_external (
  game_id        TEXT PRIMARY KEY REFERENCES games (id) ON DELETE CASCADE,
  twitch_rank    INTEGER,
  twitch_viewers INTEGER,
  twitch_at      INTEGER,
  steam_players  INTEGER,
  steam_at       INTEGER
);

-- กิจกรรมสมาชิกต่อเกมต่อโซนต่อวัน (รวบเขียน: ข้อความรวมจาก DO ทุก ≤15 วิ/ห้อง)
CREATE TABLE game_activity_daily (
  day      TEXT NOT NULL,
  zone     TEXT NOT NULL,
  game_id  TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  messages INTEGER NOT NULL DEFAULT 0,
  joins    INTEGER NOT NULL DEFAULT 0,
  lfg      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, zone, game_id)
);
CREATE INDEX game_activity_zone_idx ON game_activity_daily (zone, day);

-- ───────── โปรไฟล์: กำลังเล่น + เกมโปรด ─────────
ALTER TABLE profiles ADD COLUMN playing_game_id TEXT REFERENCES games (id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN playing_since INTEGER;
CREATE TABLE favorite_games (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id    TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX favorite_games_game_idx ON favorite_games (game_id);

-- ───────── เซิร์ฟเวอร์: ผูกเกม + แม่แบบ ─────────
ALTER TABLE servers ADD COLUMN game_id TEXT REFERENCES games (id) ON DELETE SET NULL;
ALTER TABLE servers ADD COLUMN template TEXT;
CREATE INDEX servers_game_idx ON servers (game_id, country_zone, member_count DESC);
-- ห้องประกาศ: โพสต์ได้เฉพาะ owner/admin
ALTER TABLE channels ADD COLUMN post_policy TEXT NOT NULL DEFAULT 'all' CHECK (post_policy IN ('all', 'admins'));

-- กิจกรรม/ทัวร์นาเมนต์ที่เซิร์ฟเวอร์ประกาศ: วันเวลาเท่านั้น (ไม่มีค่าสมัคร ไม่มีรางวัลเงิน — ง7)
CREATE TABLE server_events (
  id         TEXT PRIMARY KEY,
  server_id  TEXT NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 80),
  kind       TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'tournament')),
  starts_at  INTEGER NOT NULL,
  ends_at    INTEGER,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX server_events_idx ON server_events (server_id, starts_at);

-- ───────── LFG หาทีม ─────────
CREATE TABLE lfg_posts (
  id         TEXT PRIMARY KEY,
  author_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id    TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  zone       TEXT NOT NULL REFERENCES country_zones (code),
  rank       TEXT CHECK (rank IS NULL OR length(rank) <= 30),
  language   TEXT CHECK (language IS NULL OR length(language) <= 10),
  play_time  TEXT CHECK (play_time IS NULL OR length(play_time) <= 60),
  note       TEXT CHECK (note IS NULL OR length(note) <= 300),
  slots      INTEGER NOT NULL DEFAULT 1 CHECK (slots BETWEEN 1 AND 9),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed_at  INTEGER
);
CREATE INDEX lfg_list_idx ON lfg_posts (game_id, zone, expires_at);

CREATE TABLE lfg_joins (
  post_id    TEXT NOT NULL REFERENCES lfg_posts (id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  dm_thread  TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

-- ───────── กิลด์ Lumivara ↔ เซิร์ฟเวอร์ Arena ─────────
CREATE TABLE guild_links (
  provider   TEXT NOT NULL CHECK (provider IN ('lumivara')),
  guild_id   TEXT NOT NULL CHECK (length(guild_id) BETWEEN 1 AND 64),
  server_id  TEXT NOT NULL UNIQUE REFERENCES servers (id) ON DELETE CASCADE,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, guild_id)
);

-- ───────── สถานะ cron ดึงข้อมูลภายนอก (token, cursor) ─────────
CREATE TABLE ingest_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ───────── แคตตาล็อกเริ่มต้น (ใช้ได้แม้ไม่มี key ภายนอก) · Steam appid เฉพาะเกมบน Steam ─────────
INSERT INTO games (id, slug, name, name_key, steam_appid, created_at) VALUES
  ('g-valorant', 'valorant', 'VALORANT', 'valorant', NULL, 0),
  ('g-lol', 'leagueoflegends', 'League of Legends', 'leagueoflegends', NULL, 0),
  ('g-rov', 'arenaofvalor', 'Arena of Valor (RoV)', 'arenaofvalorrov', NULL, 0),
  ('g-mlbb', 'mobilelegends', 'Mobile Legends: Bang Bang', 'mobilelegendsbangbang', NULL, 0),
  ('g-freefire', 'freefire', 'Free Fire', 'freefire', NULL, 0),
  ('g-pubgm', 'pubgmobile', 'PUBG Mobile', 'pubgmobile', NULL, 0),
  ('g-pubg', 'pubg', 'PUBG: BATTLEGROUNDS', 'pubgbattlegrounds', 578080, 0),
  ('g-cs2', 'counterstrike2', 'Counter-Strike 2', 'counterstrike2', 730, 0),
  ('g-dota2', 'dota2', 'Dota 2', 'dota2', 570, 0),
  ('g-apex', 'apexlegends', 'Apex Legends', 'apexlegends', 1172470, 0),
  ('g-fortnite', 'fortnite', 'Fortnite', 'fortnite', NULL, 0),
  ('g-minecraft', 'minecraft', 'Minecraft', 'minecraft', NULL, 0),
  ('g-roblox', 'roblox', 'Roblox', 'roblox', NULL, 0),
  ('g-genshin', 'genshinimpact', 'Genshin Impact', 'genshinimpact', NULL, 0),
  ('g-gtav', 'grandtheftautov', 'Grand Theft Auto V', 'grandtheftautov', 271590, 0),
  ('g-rust', 'rust', 'Rust', 'rust', 252490, 0),
  ('g-warframe', 'warframe', 'Warframe', 'warframe', 230410, 0),
  ('g-naraka', 'narakabladepoint', 'NARAKA: BLADEPOINT', 'narakabladepoint', 1203220, 0);

-- เกมในเครือ AaiixZ (แยกจากอันดับ) · ลิงก์หน้าแรกเท่านั้น
INSERT INTO games (id, slug, name, name_key, is_affiliate, affiliate_url, created_at)
VALUES ('g-lumivara', 'lumivara', 'Lumivara', 'lumivara', 1, 'https://lumivaraonline.com', 0);
