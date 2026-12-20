-- #apk-project-check (แผน v41 · ac5 Kelvin 20 ธ.ค.): แอป Android ส่ง FirebaseApp options.projectId มากับการลงทะเบียน token FCM
-- → เทียบกับ project_id ของ service account ฝั่งเซิร์ฟเวอร์ (ต่างกัน = SENDER_ID_MISMATCH) · เพิ่มคอลัมน์ล้วน (nullable · NULL = แอปรุ่นเก่า) · ไม่แตะเงิน/กฎหมาย
ALTER TABLE fcm_tokens ADD COLUMN apk_project TEXT CHECK (apk_project IS NULL OR (length(apk_project) BETWEEN 1 AND 64 AND apk_project NOT GLOB '*[^a-z0-9-]*'));
