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
  "caller": "{\"id\":\"…\",\"name\":\"Nok\",\"avatar\":\"https://…|null\"}",
  "url": "https://app.aaiixz.com/chat/c/dm%3A…?answer=c-123", "exp": "1765612345000",
  "title": "สายเข้าจาก Nok", "body": "แตะเพื่อรับสาย", "answer": "รับ", "decline": "ปฏิเสธ", "tag": "call-c-123", "hidden": "0" }
```
- `exp` = เวลาเริ่มดัง + 45 วิ (ms) ตรง RING_TIMEOUT_MS ของ ChatRoom และ MAX_RING_MS ของหน้าแชท (#73)
- `caller` เป็น JSON string · `avatar` = null เมื่อ `hidden = "1"`
- **#call-fcm-reserved-key (26 ธ.ค. 2569)**: เดิมชื่อ `from` = key สงวนของ FCM → Google ตอบ 400 `INVALID_ARGUMENT` ทุกสาย (ปิดแอปแล้วสายไม่ดัง) · เปลี่ยนเป็น `caller` · แอปรุ่นที่ยังอ่าน `from` จะไม่เห็นชื่อคนโทร (ขึ้น "Arena") แต่ยังดัง · แอปควรอ่าน `caller` (#call-caller-key)
- ปุ่มปฏิเสธ มี 2 path (ผลเหมือนกัน: ผู้โทรได้ decline + `call_end` reason `declined` ทุกเครื่อง) · รับ: เปิด `url`
  - **แอป Android** (#call-decline-path · arena-calls `ChatApi.decline`): `POST /chat/api/call/decline {"callId"}` · cookie session ของ WebView + `Origin` ของ shell + `content-type: application/json` · **ไม่ต้องมี `x-csrf-token`** (`shellWriteOk` · อยู่ใน `SHELL_CORS` เหมือน `/api/push/fcm`) · เซิร์ฟเวอร์หา room จาก `call_invites` ที่ callee = ผู้ใช้คนนั้นเอง · ไม่ใช่สายห้อง = ลองเป็นสายทดสอบ (จบแบบ declined) · ไม่พบ/ไม่ใช่สายของตัวเอง/จบไปแล้ว = `200 {ok:false}` · ไม่มี session = 401
  - **หน้าเว็บ / service worker**: `POST /chat/api/calls/decline {"room", "callId"}` · same-origin + `x-csrf-token` (ไม่เปลี่ยน)

**หยุดดัง** — `priority HIGH` · `collapse_key call-<callId>` (แทนสายเข้าที่ยังไม่ถึงเครื่อง)
```json
{ "t": "call_end", "callId": "c-123", "reason": "answered|declined|ended|timeout", "ended": "answered|missed", "title": "…", "body": "…", "url": "…", "tag": "call-c-123", "hidden": "0" }
```
ส่งไปทุกเครื่องของคนรับเมื่อ รับสาย (answered) · ปฏิเสธ (declined) · ผู้โทรวาง (ended) · หมดเวลา (timeout)

**ข้อความ** — `ttl 86400s` · `priority HIGH` · `collapse_key <room>`
```json
{ "t": "message", "room": "dm:…", "mid": "<id ข้อความ>", "badge": "3", "title": "Nok", "body": "สวัสดี", "url": "https://app.aaiixz.com/chat/c/dm%3A…", "tag": "dm:…", "hidden": "0",
  "sender": "{\"id\":\"…\",\"name\":\"Nok\",\"avatar\":\"https://…|null\"}", "room_name": "ทีม", "ptype": "voice" }
```
- **#notify-look (issue 281)**: `body` เป็นคำตามภาษาผู้รับ ("ข้อความเสียง 0:38") ไม่ใช่อิโมจี · `sender` รูปแบบเดียวกับ `caller` · `room_name` เฉพาะกลุ่มที่มีชื่อและห้องเซิร์ฟเวอร์ · `ptype` = `voice|photo|file|sticker|location|call|text` · แจ้งเตือนระบบ "AaiixZ Chat error" = `alert` · ไม่มี key เหล่านี้ = แสดงแบบเดิม
- `hidden = "1"` = ไม่มี `sender` `room_name` `ptype` · ขนาด data ≤ 4 KB (มีเทสต์)
- `call_end` มี `sender` และ `ptype: "call"` ด้วย

### key ที่ห้ามใช้ใน data (#call-fcm-reserved-key)

เอกสาร FCM HTTP v1 (`Message.data`): ห้าม `from`, `message_type`, key ที่ขึ้นต้น `google.` / `gcm.notification.` — เซิร์ฟเวอร์กันกว้างกว่า: ขึ้นต้น `google` / `gcm` ทุกแบบ
- `sendFcmDetailed` เจอ key สงวน = **ไม่ยิง Google** · ผล `RESERVED_KEY` (เห็นใน log `[fcm] send_error RESERVED_KEY x1 key=<ชื่อ>` และสถานะสายล่าสุด `fail-RESERVED_KEY`)
- เทสต์ `test/call-push.test.ts` ตรวจ data ของ FCM ทุกแบบ (ข้อความ · สาย · call_end · สายทดสอบ) ว่าไม่มี key สงวน · มี = แดงพร้อมชื่อ key

## ฝั่งเซิร์ฟเวอร์

- secret `FCM_SERVICE_ACCOUNT` = JSON ของ service account (Firebase › Project settings › Service accounts › Generate new private key) ทั้งก้อน — Cloudflare dashboard › Workers › aaiixz-arena › Settings › Variables and Secrets › Add (Secret) · ไม่ตั้ง/ผิดรูป = ข้าม FCM เงียบ ๆ
- access token: JWT RS256 (WebCrypto) → `oauth2.googleapis.com/token` · cache ใน isolate ~1 ชม.
- token ตาย (404 `UNREGISTERED` · 400 `INVALID_ARGUMENT` ที่บอกว่า registration token ผิด) = ลบ · error อื่นเก็บไว้
- 400 `INVALID_ARGUMENT` อื่น (payload ของเราผิด) = log ชื่อ field ที่ Google ชี้ (`fieldViolations[].field`) หรือชื่อ key ที่ข้อความอ้าง เท่านั้น เช่น `[fcm] send_error INVALID_ARGUMENT x1 message.data[0].value` · ไม่มี token / ข้อความเต็มของ Google
- นับเข้างบ subrequest ต่อรอบเดียวกับ web push (`PUSH_BUDGET` 40)

## ทดสอบสายเข้า (โทรหาตัวเอง · Kelvin 15:35)

ปุ่ม "ทดสอบสายเข้า (10 วิ)" อยู่ที่หน้า `/chat/settings/notifications#test-call` (6 ภาษา · ใช้ได้ทั้งเบราว์เซอร์และในแอป) — หน้า /me ของแอปลิงก์มาที่นี่

| | |
| --- | --- |
| `POST /chat/api/push/test-call` | ต้องล็อกอิน · ≤ 3 ครั้ง/10 นาที/ผู้ใช้ (เกิน = 429 `rate_limited`) → `{id, state:"waiting", ring_at, end_at, devices, sent, web, fcm, ended, answered_at, remaining, registered}` |
| `GET /chat/api/push/test-call?id=<id>` | ผล: `state` waiting → ringing → ended · `devices` = เครื่องที่ส่ง · `sent` = ส่งสำเร็จ · `web`/`fcm` แยกช่องทาง · `ended` answered/declined/timeout |
| `POST /chat/api/push/test-call/answer {id}` | หน้าผลเรียกเมื่อกดรับ → call_end answered ทุกเครื่อง |
| `POST /chat/api/calls/decline {room:"push-test", callId}` · แอป: `POST /chat/api/call/decline {callId}` | ปฏิเสธสายทดสอบ (ใช้ API เดียวกับสายจริง) |

- รอ 10 วิ (alarm ใน UserHub ของผู้ใช้) แล้วส่งสายทดสอบไป **ทุกเครื่องของผู้ใช้คนนั้นเท่านั้น** (web push + FCM) · ไม่มีช่องระบุผู้รับ = ใช้โทรหาคนอื่นไม่ได้
- payload เหมือนสายจริง + `test: "true"` (FCM) / `test: true` (web push) · `room = "push-test"` · `caller = {"id":"test","name":"ทดสอบสายเข้า" (ตามภาษา),"avatar":null}`
- `url` = `https://app.aaiixz.com/chat/settings/notifications?testcall=<id>` → กดรับ = หน้าผลทดสอบ (ไม่เปิด WebRTC)
- ครบ 45 วิไม่รับ = `call_end` reason `timeout` · error: 422 `no_devices` / `calls_off` / `push_disabled`

## ผลทดสอบสายเข้าจากแอป (Kelvin 15:49)

`POST /chat/api/push/test-call/result` (ต้องล็อกอิน · ส่งซ้ำได้ = อัปเดตเฉพาะช่องที่ส่งมา เช่น ส่ง `delivered` ตอนสายถึง แล้วค่อยส่ง `rang` หลังผู้ใช้ตอบ)
```json
{ "callId": "test-…", "model": "Samsung SM-A546E", "android": "14", "appVer": "1.4.0",
  "perms": { "notify": true, "fullscreen": false, "battery": false, "ringtone": true },
  "delivered": 1765612345678, "rang": true, "firstRun": true }
```
- `callId` ต้องเป็นสายทดสอบของผู้ใช้คนนี้ (ไม่ใช่ = 404 · ผิดรูป = 422) · ทุกฟิลด์อื่นไม่บังคับ
- `perms.*` / `rang` / `firstRun` = boolean · `delivered` = เวลาถึงเครื่อง (ms epoch) ห่างจากเวลาส่งไม่เกิน −5 นาที…+1 ชม. · `model` ≤ 80 · `android` ≤ 20 · `appVer` ≤ 40
- perms: `battery` = true เมื่อแอปได้รับยกเว้นการประหยัดแบต · `fullscreen` = USE_FULL_SCREEN_INTENT · `ringtone` = ช่องแจ้งเตือนสายเข้ามีเสียง
- เก็บตาราง `test_call_results` 90 วัน · ฟิลด์อื่นที่ส่งมา (เบอร์/IMEI/ตำแหน่ง) ถูกทิ้ง ไม่เก็บ
- แอดมิน: `/chat/admin/test-calls` สรุปตามรุ่นเครื่อง + Android: ทดสอบกี่ครั้ง · ดังกี่ % (จากคนที่ตอบ) · สิทธิ์ที่ไม่ผ่านบ่อยสุด · เวลาถึงเครื่องเฉลี่ย

## สายล่าสุดส่งถึงมือถือไหม — `lastCallPush` (#push-skip-reason · แผน v42 · ac5 Kelvin 20 ธ.ค. 23:32)

`GET /chat/api/push` (endpoint เดิมที่ /me ของ shell ใช้อยู่ · CORS app.aaiixz.com + credentials · ต้องล็อกอิน · อ่านได้เฉพาะบัญชีตัวเอง) มีฟิลด์เพิ่ม:
```json
{ "enabled": true, "devices": 1, "…": "…",
  "lastCallPush": { "at": 1766225520000, "callId": "c-…", "result": "skip-open-page", "here": false, "hubs": 1, "devicesOk": 0 } }
```
- `lastCallPush` = `null` เมื่อบัญชีนี้ยังไม่เคยมีสายเข้า (หลัง deploy นี้) · เก็บ 1 แถวต่อบัญชี เขียนทับทุกสาย (1:1 และสายกลุ่ม) · ไม่มี token / ชื่อคนโทร / id คนโทร
- `at` = เวลาที่สายเริ่มดัง (ms epoch) · `here` = เปิดห้องแชทนี้อยู่ · `hubs` = จำนวนหน้า/แท็บแอปอื่นที่เห็นอยู่ตอนเริ่มดัง · `devicesOk` = เครื่องที่ส่งสำเร็จ (รอบแรก)
- `result`:

| result | ความหมาย | บรรทัดแนะนำใน /me (th) |
| --- | --- | --- |
| `sent` | ส่งถึงเครื่องแล้ว `devicesOk` เครื่อง · ถ้า `here` / `hubs` > 0 = ส่ง FCM ทั้งที่มีหน้าแชทเปิดอยู่ (#call-push-always) | สายล่าสุดส่งถึงมือถือแล้ว ✅ (มีหน้าแชทเปิดอยู่ N หน้า) |
| `skip-open-page` | ไม่ส่ง เพราะมีหน้าแชทเปิดอยู่ และไม่มีแอป Android ลงทะเบียน (web push ไม่ส่งเมื่อหน้าเปิด) | สายล่าสุดไม่ได้ส่งถึงมือถือ เพราะมีหน้าแชทเปิดอยู่และยังไม่มีแอปในมือถือ |
| `skip-no-device` | ไม่มีเครื่องที่ลงทะเบียนรับแจ้งเตือน (หรือเซิร์ฟเวอร์ยังไม่ตั้ง push) | สายล่าสุดไม่ได้ส่งถึงมือถือ เพราะยังไม่มีเครื่องลงทะเบียนรับสาย |
| `fail-<รหัส>` | ส่งแล้วไม่สำเร็จ เช่น `fail-SENDER_ID_MISMATCH` / `fail-UNREGISTERED` / `fail-no_access_token` / `fail-unknown` | สายล่าสุดส่งไม่สำเร็จ (รหัส <รหัส>) |
| `queued` | กำลังส่งรอบแรก (ปกติเห็นแค่ ~1–2 วิแรก) | กำลังส่ง… |

- ข้อความใน /me เป็นของ shell (แปลเอง 6 ภาษา) · รหัสหลัง `fail-` แสดงตามตัว ไม่ใช่ข้อความดิบจาก Google
- #call-push-always (ac5 Kelvin 20 ธ.ค. 23:51): สายเข้า **ส่ง FCM ไปทุกเครื่อง Android ของคนรับเสมอ** แม้มีหน้าแชทเปิดอยู่ (payload เดิม data-only HIGH ttl 45 วิ collapse `call-<id>`) · web push ยังส่งเฉพาะเมื่อไม่มีหน้าเปิด · ข้อความแชททั่วไปไม่เปลี่ยน
- รับ/ปฏิเสธที่เครื่องไหนก่อน (รวมหน้าแชทในคอม) → `call_end` (callId เดิม · reason answered/declined) ถึงทุกเครื่อง → แอปต้องหยุดดังเมื่อ `callId` ตรงกับสายที่กำลังดัง
