-- #kool-voice-short: หน้าอัด stt-lab รองรับหลายภาษา (เดิมลาวอย่างเดียว) — ลิงก์เชิญเก่าคงเป็น 'lo'
ALTER TABLE stt_lab_invites ADD COLUMN lang TEXT NOT NULL DEFAULT 'lo';
