# FCM สำหรับแอป Android (#call-push-fcm)

แอป Android (Capacitor WebView · `com.aaiixz.arena`) รับ web push ไม่ได้ → แชทส่ง **FCM HTTP v1** คู่กับ web push เดิม
กติกาเดียวกับ web push ทุกข้อ (เปิด/ปิด สาย·ข้อความ · ปิดเสียงห้อง · ซ่อนข้อความบนจอล็อก · ภาษาผู้รับ · ห้องส่วนตัวตัดข้อความสั้น) — ดู `notify-contract-v2.md`

## ลงทะเบียน token

| | |
| --- | --- |
| `POST /chat/api/push/fcm` | body `{"token": "<FCM token>", "app": "com.aaiixz.arena", "ver": "1.4.0"}` → `{"ok": true, "enabled": <server ตั้ง FCM แล้วไหม>}` |
| `DELETE /chat/api/push/fcm` | body `{"token": "<FCM token>"}` (ออกจากระบบ / ปิดแจ้งเตือนในแอป) → `{"ok": true}` |

- ต้องล็อกอิน (cookie `__Host-eh_sid`) + CSRF ตาม mutation ทั่วไป (`x-csrf-token`) หรือแบบ shell (Origin ∈ SHELL_ORIGINS + `Content-Type: application/json`)
- token `[A-Za-z0-9_:.-]{20,4096}` · app = ชื่อแพ็กเกจ · ver ไม่บังคับ (≤ 40) · ผิด = 422
- ≤ 10 เครื่อง/ผู้ใช้ (เกิน = ลบอันเก่าสุด) · token เดิมแต่บัญชีใหม่ (เครื่องเดียวกันเปลี่ยนบัญชี) = ย้ายเป็นของบัญชีใหม่
- เรียกซ้ำได้ทุกครั้งที่เปิดแอป / `onNewToken`

## data ที่ส่ง (data-only · ทุกค่าเป็น string)

ทุกแบบมี `t`, `title`, `body`, `url` (ลิงก์เต็ม `https://app.aaiixz.com/chat/...`), `tag`, `hidden` (`"1"` = ผู้ใช้ซ่อนข้อความบนจอล็อก)

**สายเข้า** — android `priority HIGH` · `ttl 45s` · `collapse_key call-<callId>` · ส่งครั้งเดียวต่อสาย (แอปดังเองจนถึง `exp`)
```json
{ "t": "call", "callId": "c-123", "room": "dm:…", "kind": "audio|video",
  "from": "{\"id\":\"…\",\"name\":\"Nok\",\"avatar\":\"https://…|null\"}",
  "url": "https://app.aaiixz.com/chat/c/dm%3A…?answer=c-123", "exp": "1765612345000",
  "title": "สายเข้าจาก Nok", "body": "แตะเพื่อรับสาย", "answer": "รับ", "decline": "ปฏิเสธ", "tag": "call-c-123", "hidden": "0" }
```
- `exp` = เวลาเริ่มดัง + 45 วิ (ms) ตรง RING_TIMEOUT_MS ของ ChatRoom และ MAX_RING_MS ของหน้าแชท (#73)
- `from` เป็น JSON string · `avatar` = null เมื่อ `hidden = "1"`
- ปุ่มปฏิเสธ: `POST /chat/api/calls/decline {"room", "callId"}` · รับ: เปิด `url`

**หยุดดัง** — `priority HIGH` · `collapse_key call-<callId>` (แทนสายเข้าที่ยังไม่ถึงเครื่อง)
```json
{ "t": "call_end", "callId": "c-123", "reason": "answered|declined|ended|timeout", "ended": "answered|missed", "title": "…", "body": "…", "url": "…", "tag": "call-c-123", "hidden": "0" }
```
ส่งไปทุกเครื่องของคนรับเมื่อ รับสาย (answered) · ปฏิเสธ (declined) · ผู้โทรวาง (ended) · หมดเวลา (timeout)

**ข้อความ** — `ttl 86400s` · `priority HIGH` · `collapse_key <room>`
```json
{ "t": "message", "room": "dm:…", "mid": "<id ข้อความ>", "badge": "3", "title": "Nok", "body": "สวัสดี", "url": "https://app.aaiixz.com/chat/c/dm%3A…", "tag": "dm:…", "hidden": "0" }
```

## ฝั่งเซิร์ฟเวอร์

- secret `FCM_SERVICE_ACCOUNT` = JSON ของ service account (Firebase › Project settings › Service accounts › Generate new private key) ทั้งก้อน — Cloudflare dashboard › Workers › aaiixz-arena › Settings › Variables and Secrets › Add (Secret) · ไม่ตั้ง/ผิดรูป = ข้าม FCM เงียบ ๆ
- access token: JWT RS256 (WebCrypto) → `oauth2.googleapis.com/token` · cache ใน isolate ~1 ชม.
- token ตาย (404 `UNREGISTERED` · 400 `INVALID_ARGUMENT` ที่บอกว่า registration token ผิด) = ลบ · error อื่นเก็บไว้
- นับเข้างบ subrequest ต่อรอบเดียวกับ web push (`PUSH_BUDGET` 40)

## ทดสอบสายเข้า (โทรหาตัวเอง · Kelvin 15:35)

ปุ่ม "ทดสอบสายเข้า (10 วิ)" อยู่ที่หน้า `/chat/settings/notifications#test-call` (6 ภาษา · ใช้ได้ทั้งเบราว์เซอร์และในแอป) — หน้า /me ของแอปลิงก์มาที่นี่

| | |
| --- | --- |
| `POST /chat/api/push/test-call` | ต้องล็อกอิน · ≤ 3 ครั้ง/10 นาที/ผู้ใช้ (เกิน = 429 `rate_limited`) → `{id, state:"waiting", ring_at, end_at, devices, sent, web, fcm, ended, answered_at, remaining, registered}` |
| `GET /chat/api/push/test-call?id=<id>` | ผล: `state` waiting → ringing → ended · `devices` = เครื่องที่ส่ง · `sent` = ส่งสำเร็จ · `web`/`fcm` แยกช่องทาง · `ended` answered/declined/timeout |
| `POST /chat/api/push/test-call/answer {id}` | หน้าผลเรียกเมื่อกดรับ → call_end answered ทุกเครื่อง |
| `POST /chat/api/calls/decline {room:"push-test", callId}` | ปฏิเสธสายทดสอบ (ใช้ API เดียวกับสายจริง) |

- รอ 10 วิ (alarm ใน UserHub ของผู้ใช้) แล้วส่งสายทดสอบไป **ทุกเครื่องของผู้ใช้คนนั้นเท่านั้น** (web push + FCM) · ไม่มีช่องระบุผู้รับ = ใช้โทรหาคนอื่นไม่ได้
- payload เหมือนสายจริง + `test: "true"` (FCM) / `test: true` (web push) · `room = "push-test"` · `from = {"id":"test","name":"ทดสอบสายเข้า" (ตามภาษา),"avatar":null}`
- `url` = `https://app.aaiixz.com/chat/settings/notifications?testcall=<id>` → กดรับ = หน้าผลทดสอบ (ไม่เปิด WebRTC)
- ครบ 45 วิไม่รับ = `call_end` reason `timeout` · error: 422 `no_devices` / `calls_off` / `push_disabled`
