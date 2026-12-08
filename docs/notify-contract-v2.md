# สัญญาแจ้งเตือน v2 ฝั่งแชท (#notify-contract-v2 · arena-superapp docs/notify-contract.md "v2")

หลักการ: บน app.aaiixz.com 1 เครื่อง = SW ของแอป (`/sw.js` scope `/`) = 1 push subscription ใช้ร่วมแอป+แชท

| ข้อ | สถานะ | ที่ |
| --- | --- | --- |
| 1 ไม่ลง SW เอง · ปุ่มของแชทใช้ `serviceWorker.ready` + คีย์เดียวกัน | มีแล้ว (#68) — `getSubscription()` ก่อน ไม่มีค่อย `subscribe` | `RegisterSW.tsx` · `lib/push-client.ts` |
| 2 `GET /chat/api/push/key` → `{publicKey}` ไม่ต้องล็อกอิน · `Cache-Control: public, max-age=3600` · ไม่มีคีย์ = 404 | ใหม่ | `router.ts` |
| 3 upsert ตาม endpoint · ส่งทุกเครื่องของบัญชี (≤ 10 เครื่อง) | มีแล้ว | `services/push.ts` `subscribe` |
| 4 404/410 = ลบ · สาย Urgency high + TTL เวลาดังที่เหลือ (#73) · ข้อความ Urgency high TTL 86400 · Topic ต่อห้อง | ข้อความกลุ่ม/ห้องเซิร์ฟเวอร์เปลี่ยนจาก normal → high | `realtime/chat-room.ts` |
| 5 payload `kind` = `message` / `call` / `call_end` / `test` · `badge` (ข้อความเท่านั้น) · ลิงก์เต็ม `https://app.aaiixz.com/chat/...` เมื่อสมัครจากแอป | ใหม่ | `services/push.ts` `pushUrl` `unreadBadges` |
| 6 `POST /chat/api/push/test` `{endpoint}` (ล็อกอิน + `x-csrf-token`) → push ทดสอบ 1 อัน · endpoint ของบัญชีอื่น = 404 · เว้น 12 วิ (429) · 404/410 = ลบ | ใหม่ | `services/push.ts` `sendTestPush` · migration `0027_push_test.sql` |
| 7 เครื่องที่มีทั้ง arena.aaiixz.com และแอป | ใหม่ (แผนเลือก #plan-v8-0047) — tag รวมได้เฉพาะใน SW เดียวกัน จึงใช้แถบ "ย้ายไปที่แอป" บน /home ของ arena.aaiixz.com เมื่อเครื่องนี้เปิดแจ้งเตือนอยู่ + บัญชีมีเครื่องที่สมัครผ่านแอป (`app_devices` ใน `GET /chat/api/push`) → กดแล้วยกเลิก subscription ของ arena ในเครื่องนี้ · ไม่ลบเอง · ไม่ใช่ตอนนี้ = ไม่ถาม 30 วัน · 6 ภาษา | `components/PushPrompt.tsx` · ภาพ `docs/review/notify-contract-v2/` |

`badge` = ยอดค้างจริง (ค่าเต็ม ไม่ใช่ +1 · Topic ต่อห้องแทนที่ข้อความที่ยังไม่ส่งได้ไม่ผิดเลข): ห้องของข้อความนี้ = จำนวนข้อความยังไม่อ่านจริงของผู้รับ (นับใน DO ของห้อง · อย่างน้อย 1) + ห้องอื่นที่ยังไม่อ่านห้องละ 1 (DM/กลุ่ม + ห้องเซิร์ฟเวอร์ชุดเดียวกับรายการแชท · ไม่นับห้องปิดเสียง/18+ · เหมือนส่วนที่ไม่ได้นับละเอียดของ `/chat/api/shell/unread`) · query D1 เดียวต่อรอบส่ง · เปิดแอปแล้วแอปตั้งตัวเลขจริงทับ

### #icon-badge-count-chat (Kelvin "มีตัวเลขข้อความขึ้นที่ icon")
- payload ข้อความเพิ่ม `room` (id ห้อง เช่น `dm:<id>`) + `mid` (id ข้อความ) · `tag` ยังเป็นต่อห้องเหมือนเดิม (แอปต่อ `mid` เอง) · Topic ต่อห้องเหมือนเดิม
- SW แชท (`/chat/sw.js` บน arena.aaiixz.com และแอปติดตั้ง arena): 1 แจ้งเตือนต่อข้อความ (`tag = <room>#<mid>`) สูงสุด 5/ห้อง (ปิดอันเก่าสุด) → Android นับเลขบนไอคอนจากจำนวนแจ้งเตือนที่ค้าง · เปิด/อ่านห้อง = แอปส่งรายการห้องที่ยังไม่อ่านให้ SW → ปิดแจ้งเตือนทุกข้อความของห้องที่อ่านแล้ว · iPhone/คอม `setAppBadge(badge)` จากค่าใน payload
- server เก่าที่ไม่มี `mid` → SW ใช้แบบรวม "(3) …" ต่อห้องเหมือนเดิม

payload เต็ม: `{ title, body, url, tag, hidden, kind, badge?, room?, mid?, actions?, call?, ended?, callback? }` — รายละเอียดสาย/พลาดสายดู `docs/call-ring-max.md` (#73)
SW ของแชทเอง (arena.aaiixz.com) ถือ `kind: "message"` เหมือนข้อความเดิม (ไม่มี kind)
