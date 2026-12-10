-- #chat-pin: ปักหมุดแชท 1:1 / กลุ่ม / ห้องเซิร์ฟเวอร์ ไว้บนสุดของรายการแชท · ต่อบัญชี (ตามทุกเครื่อง) · สูงสุด 5 (ตรวจใน services/chats.ts)
-- ออกกลุ่ม/ออกเซิร์ฟเวอร์/ลบเพื่อน/ถูกเตะ = หมุดหาย (ลบใน service + ล้างหมุดที่ไม่มีสิทธิ์แล้วตอนโหลดรายการ)
-- ถอย: ตารางใหม่ตารางเดียว ไม่แตะตารางเดิม → โค้ดเวอร์ชันก่อนหน้าไม่อ่านตารางนี้ (rollback โค้ดได้เลย) · ลบทิ้งได้ด้วย DROP TABLE chat_pins
CREATE TABLE chat_pins (
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  room      TEXT NOT NULL CHECK (room LIKE 'dm:%' OR room LIKE 'channel:%'),
  pinned_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room)
) WITHOUT ROWID;
