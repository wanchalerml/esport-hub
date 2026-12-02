-- #esport-profile (Kelvin 2 ธ.ค. 2569 01:36): ตั้งค่าโปรไฟล์ + ความเป็นส่วนตัว (ไม่แตะเงิน)
-- ห้ามช่องเบอร์โทร/ที่อยู่/โรงเรียน · วันเกิดแก้เองไม่ได้ (เดิม) · ผู้เยาว์: บังคับเห็นเฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกันใน services/profile-settings.ts
ALTER TABLE profiles ADD COLUMN bio TEXT CHECK (bio IS NULL OR length(bio) <= 160);
ALTER TABLE profiles ADD COLUMN status_emoji TEXT CHECK (status_emoji IS NULL OR length(status_emoji) <= 16);
ALTER TABLE profiles ADD COLUMN status_text TEXT CHECK (status_text IS NULL OR length(status_text) <= 60);
ALTER TABLE profiles ADD COLUMN status_expires_at INTEGER;
ALTER TABLE profiles ADD COLUMN banner TEXT NOT NULL DEFAULT 'violet';
ALTER TABLE profiles ADD COLUMN avatar_mode TEXT NOT NULL DEFAULT 'letter' CHECK (avatar_mode IN ('letter', 'google', 'upload'));
ALTER TABLE profiles ADD COLUMN username_changed_at INTEGER;
ALTER TABLE profiles ADD COLUMN profile_visibility TEXT NOT NULL DEFAULT 'everyone' CHECK (profile_visibility IN ('everyone', 'friends'));
ALTER TABLE profiles ADD COLUMN show_online INTEGER NOT NULL DEFAULT 1 CHECK (show_online IN (0, 1));
ALTER TABLE profiles ADD COLUMN show_playing INTEGER NOT NULL DEFAULT 1 CHECK (show_playing IN (0, 1));

-- รูปโปรไฟล์ที่อัปโหลด (ย่อ/ครอปในเครื่องแล้ว ≤ 200 KB) — ไม่ใช้ R2 · เสิร์ฟผ่าน URL ลับ (capability) + cache ของ Cloudflare (สแกน CSAM แบบรูปแนบ)
CREATE TABLE avatars (
  user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  mime       TEXT NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  data       BLOB NOT NULL,
  bytes      INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 204800),
  updated_at INTEGER NOT NULL
);

-- ไอดีในเกมต่อเกม + ใครเห็น
CREATE TABLE game_handles (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id    TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  handle     TEXT NOT NULL CHECK (length(handle) BETWEEN 1 AND 40),
  visibility TEXT NOT NULL DEFAULT 'friends' CHECK (visibility IN ('everyone', 'friends', 'hidden')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
