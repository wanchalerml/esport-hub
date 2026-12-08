# สัญญา API: ตัวเลขยังไม่อ่าน + push สำหรับ shell (#arena-unread-api · #arena-phase4-chat)

สำหรับ DEV ของ AaiixZ Super Apps (`https://app.aaiixz.com`) · ตรงกับ arena-superapp `docs/notify-contract.md` §1 · ฝั่ง Arena = `src/server/services/chats.ts` (`shellUnread`) + `src/server/security.ts` (`SHELL_CORS`, `shellWriteOk`)

## เรียก

```js
const r = await fetch("https://arena.aaiixz.com/api/shell/unread", { credentials: "include" });
```

- ไม่ต้องส่ง header เพิ่ม (simple request) · preflight ตอบ `204` + `Allow-Methods: GET, POST, DELETE` + `Allow-Headers: content-type, accept`
- ใช้ cookie session ของ Arena (`__Host-eh_sid`, host-only, SameSite=Lax) — `app.aaiixz.com` กับ `arena.aaiixz.com` เป็น same-site เบราว์เซอร์จึงส่ง cookie ให้เมื่อ `credentials: "include"` (ไม่พึ่ง third-party cookie)
- CORS: `Access-Control-Allow-Origin` = origin ของ shell ตรงตัวเท่านั้น + `Access-Control-Allow-Credentials: true` + `Vary: Origin`
  - รายการ origin = `SHELL_ORIGINS` (คั่นด้วย `,`) หรือ `SHELL_ORIGIN` ค่าเริ่ม `https://app.aaiixz.com` — ตัวเดียวกับ SSO
  - เปิดเฉพาะ `GET /api/shell/unread` · `GET /api/push` · `POST`/`DELETE /api/push/subscriptions` · endpoint อื่นของ Arena ยังเป็น same-origin อย่างเดิม · origin อื่น (รวม `aaiixz.com`, `http://`, subdomain อื่น) ไม่ได้ ACAO
- `Cache-Control: no-store`

## ตอบ

`200`
```json
{
  "unread": 7,
  "rooms": 2,
  "exact": true,
  "top": [
    { "room": "dm:8b1c…", "kind": "dm", "title": "Nok", "unread": 5, "last_at": 1765180000000 },
    { "room": "channel:3f2a…", "kind": "channel", "title": "Arena Fans", "unread": 2, "last_at": 1765170000000 }
  ]
}
```

| ช่อง | ความหมาย |
| --- | --- |
| `unread` | จำนวนข้อความยังไม่อ่านรวม (ไม่นับของตัวเอง · ไม่นับที่ถูกลบ · **ไม่นับห้องที่ปิดเสียง**) = ตัวเลข badge แท็บแชท |
| `rooms` | จำนวนห้องที่มีข้อความยังไม่อ่าน (ไม่นับห้องที่ปิดเสียง) |
| `exact` | `false` = ตัวเลขเป็นค่าต่ำสุด (มีห้องยังไม่อ่าน > 10 ห้อง: นับจริง 10 ห้องล่าสุด ห้องที่เหลือนับห้องละ 1 · หรือห้องใดเกิน 99) → แสดงเป็น `99+`/`n+` |
| `top` | ≤ 5 ห้องยังไม่อ่านล่าสุด (เรียงตามข้อความล่าสุด) |
| `top[].room` | id ห้อง → เปิดแชท `https://arena.aaiixz.com/c/${encodeURIComponent(room)}` |
| `top[].kind` | `dm` · `group` · `channel` |
| `top[].title` | ชื่อเพื่อน (DM) · ชื่อกลุ่ม · ชื่อเซิร์ฟเวอร์ (ห้องเซิร์ฟเวอร์) |
| `top[].unread` | จำนวนยังไม่อ่านในห้อง (1–99) |
| `top[].last_at` | เวลาข้อความล่าสุด (ms epoch) |

- **ไม่มีเนื้อหาข้อความ ไม่มีชื่อผู้ส่ง ไม่มีรูป** · ห้องชุดเดียวกับหน้ารายการแชท (DM + กลุ่ม + ห้องเซิร์ฟเวอร์ที่ติดตาม · ผู้เยาว์ไม่เห็นห้อง 18+)
- `exact`/`top` เป็นช่องเพิ่ม (shell ไม่ใช้ก็ได้)

ผิดพลาด
| สถานะ | body | shell ควรทำ |
| --- | --- | --- |
| `401` | `{"error":"not_authenticated"}` | ซ่อนตัวเลข · ปุ่มเปิด Arena ไป `https://arena.aaiixz.com/api/auth/sso/start` (ล็อกอินเดียว) |
| `403` | `{"error":"parental_consent_required"}` / `{"error":"account_suspended"}` / `{"error":"onboarding_required"}` ฯลฯ | ซ่อนตัวเลข · เปิด Arena ให้ผู้ใช้จัดการเอง |
| `5xx` / network | — | ซ่อนตัวเลข ลองใหม่รอบถัดไป |

## push จาก shell

- `GET /api/push` (เดิม) → ใช้ `publicKey` (VAPID ของแชท) · ไม่ล็อกอิน 401
- `POST /api/push/subscriptions` body = `PushSubscription.toJSON()` · `content-type: application/json` · **ไม่ต้องมี `x-csrf-token`** เมื่อครบ: Origin ∈ SHELL_ORIGINS + json + `Sec-Fetch-Site` = `same-site` หรือไม่มี
  - เก็บ `origin = https://app.aaiixz.com` (ต้องอยู่ใน `PUSH_EXTRA_ORIGINS` · ตั้งใน `wrangler.jsonc` production แล้ว)
- `DELETE /api/push/subscriptions` body `{"endpoint": "..."}` เงื่อนไขเดียวกัน
- payload เหมือนเดิม `{ title, body, url, tag, hidden, kind }` · ตั้งค่า prefs/ปิดเสียง ยังทำในหน้า Arena เท่านั้น

## ความถี่

- เรียกเมื่อเปิด shell / กลับมาที่แท็บ (`visibilitychange`) และไม่บ่อยกว่า **1 ครั้ง/60 วินาที** ต่อแท็บ
- ทุกคำขอเปิด Durable Object สูงสุด 10 ห้อง (เฉพาะห้องที่ยังไม่อ่าน) — อยู่ในโควตาฟรี ถ้าเรียกตามข้างบน
- ไม่มี realtime/push ในเฟสนี้ (ถ้าต้องการ เสนอ WebSocket `/api/hub` แยกภายหลัง)

## ทางเลือกที่ปลอดภัยกว่า (ยังไม่ทำ · รอเลือก)

token สั้นที่ออกตอน SSO (เช่น `Authorization: Bearer` อายุ 10 นาที, scope `unread:read`, ผูก `iss`) — ไม่ต้องใช้ cookie ข้ามโดเมนเลย แต่ shell ต้องเก็บ/ต่ออายุ token เอง · ตอนนี้ใช้ CORS + cookie เพราะเปิดแค่ GET อ่านตัวเลข ไม่มีเนื้อหา และ origin ถูกล็อกตรงตัว
