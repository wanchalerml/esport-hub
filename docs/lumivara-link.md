# สเปก: ปุ่ม "คุยกับกิลด์บน Arena" ในเกม Lumivara (#esport-p3 ข้อ 8)

สำหรับทีมพัฒนาเกม Lumivara · ฝั่ง Arena ทำเสร็จแล้ว (`src/server/services/guild.ts`, หน้า `/link/lumivara`)
**ห้ามแตะ** shop / การเติม Gold / ทางรับเงินของเกม — ลิงก์นี้ส่งแค่ข้อมูลกิลด์

## ขั้นตอน
1. ผู้เล่นกดปุ่ม "คุยกับกิลด์บน Arena" ในเกม
2. **เซิร์ฟเวอร์เกม** (ไม่ใช่ client) สร้างลิงก์ที่เซ็นแล้ว แล้วส่งให้เกมเปิดเบราว์เซอร์:
   ```
   https://arena.aaiixz.com/link/lumivara?guild=<guild>&name=<name>&role=<role>&exp=<exp>&nonce=<nonce>&sig=<sig>
   ```
3. Arena ตรวจลายเซ็น → ผู้เล่นล็อกอิน Arena (บัญชีแยกจากบัญชีเกม) →
   - กิลด์มีเซิร์ฟเวอร์บน Arena แล้ว → ปุ่ม "เข้าเซิร์ฟเวอร์กิลด์" (เข้าได้เลย ไม่ต้องใช้โค้ดเชิญ)
   - ยังไม่มี + `role=leader` → ปุ่ม "สร้างเซิร์ฟเวอร์กิลด์" (แม่แบบ: ประกาศ (เฉพาะแอดมิน) / แชท / หาปาร์ตี้ / ห้องเสียง · ผูกเกม Lumivara)
   - ยังไม่มี + `role=member` → "รอหัวกิลด์สร้าง"

## พารามิเตอร์
| ชื่อ | ค่า |
| --- | --- |
| `guild` | id กิลด์ในเกม · `[A-Za-z0-9_-]{1,64}` |
| `name` | ชื่อกิลด์ 1–60 ตัวอักษร (UTF-8) |
| `role` | `leader` (หัวกิลด์) หรือ `member` |
| `exp` | เวลาหมดอายุ unix **วินาที** · ต้องอยู่ในอนาคต และ ≤ 15 นาทีจากตอนนี้ (แนะนำ +5 นาที) |
| `nonce` | ค่าสุ่มใหม่ทุกครั้ง `[A-Za-z0-9_-]{16,64}` (แนะนำ 16 ไบต์สุ่ม → base64url) · **ใช้ได้ครั้งเดียว** ตอนกดเข้า/สร้าง |
| `sig` | HMAC-SHA256 เป็น hex ตัวเล็ก 64 ตัว |

## ลายเซ็น
```
payload = "v2\n" + guild + "\n" + name + "\n" + role + "\n" + exp + "\n" + nonce
sig     = hex( HMAC_SHA256(key = LUMIVARA_LINK_SECRET, message = UTF-8(payload)) )
```
- `\n` = ขึ้นบรรทัด (0x0A) · `name` ใช้ค่าเดียวกับที่ใส่ใน URL (ก่อน URL-encode)
- ทุกพารามิเตอร์ต้อง URL-encode ตอนประกอบลิงก์
- secret เก็บที่เซิร์ฟเวอร์เกมเท่านั้น ห้ามฝังใน client/แอป

ตัวอย่าง (Node.js):
```js
import { createHmac } from "node:crypto";
import { randomBytes } from "node:crypto";
const exp = Math.floor(Date.now() / 1000) + 300;
const nonce = randomBytes(16).toString("base64url");
const payload = ["v2", guildId, guildName, role, exp, nonce].join("\n");
const sig = createHmac("sha256", process.env.LUMIVARA_LINK_SECRET).update(payload, "utf8").digest("hex");
const url = "https://arena.aaiixz.com/link/lumivara?" + new URLSearchParams({ guild: guildId, name: guildName, role, exp: String(exp), nonce, sig });
```

## ผลที่ Arena ตอบ
| กรณี | ผล |
| --- | --- |
| ลายเซ็นผิด / พารามิเตอร์ผิดรูป / `exp` ไกลเกิน 15 นาที | "ลิงก์ไม่ถูกต้อง" |
| `exp` ผ่านไปแล้ว | "ลิงก์หมดอายุ" — ให้ผู้เล่นกดปุ่มในเกมใหม่ |
| ลิงก์ถูกใช้ไปแล้ว (nonce ซ้ำ) | "ลิงก์ถูกใช้แล้ว" — กดปุ่มในเกมใหม่ |
| ผู้เล่นถูกแบนจากเซิร์ฟเวอร์กิลด์ | เข้าไม่ได้ |
| Arena ยังไม่ได้ตั้ง `LUMIVARA_LINK_SECRET` | "ยังไม่ได้ตั้งค่า" (ไม่ error) |

## ความปลอดภัย
- ลิงก์ใช้ได้ครั้งเดียว (nonce) และหมดอายุ ≤ 15 นาที — ส่งต่อให้คนอื่นใช้ซ้ำไม่ได้ (เปิดดูหน้าได้ แต่กดเข้า/สร้างได้ครั้งเดียว)
- ผู้เล่นที่ถูกแบนจากเซิร์ฟเวอร์กิลด์เข้าผ่านลิงก์ไม่ได้
- ลิงก์ไม่ผูกบัญชีเกมกับบัญชี Arena (เชื่อมบัญชีรอคำสั่ง)
- กติกาอายุ/วัยรุ่นของ Arena ยังใช้ตามปกติ (บัญชีที่รอผู้ปกครองยินยอมเข้าไม่ได้)

## Secret
`LUMIVARA_LINK_SECRET`: สุ่มยาว ≥ 32 ไบต์ — Kelvin ใส่เองทั้งใน Worker ของ Arena (Settings → Variables and Secrets → Secret) และในเซิร์ฟเวอร์เกม · ห้ามใส่ในโค้ด/แชท
