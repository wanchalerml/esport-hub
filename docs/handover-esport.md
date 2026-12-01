# Handover — AaiixZ Arena (repo esport-hub)

## สถานะ (1 ธ.ค. 2569 · #esport-cf)
ย้ายจาก Supabase/Netlify (PR #1) → **Cloudflare ทั้งหมด** ตามที่ Kelvin ยืนยัน · PR ใหม่ต่อจาก PR #1

| ข้อ | งาน | สถานะ |
| --- | --- | --- |
| 1 | Next.js บน Workers (`@opennextjs/cloudflare` + wrangler, custom entry `worker.ts`) | ✅ build ผ่าน · gzip 929 KiB (เพดาน Free 3 MiB) |
| 2 | D1: schema 16 ตาราง (Postgres → SQLite) + ตาราง auth 5 ตาราง | ✅ `migrations/0001_init.sql` |
| 3 | แทน RLS: `src/server/authz.ts` + `services/*` · ESLint ห้ามหน้า/route query ตรง | ✅ |
| 4 | Durable Object `ChatRoom` (SQLite + WebSocket Hibernation) 1 ตัว/ห้อง: ข้อความสด, presence, typing, ยังไม่อ่าน | ✅ |
| 5 | Auth ทำเอง: Google + Discord OAuth (state + PKCE) + ลิงก์อีเมล · cookie HttpOnly + CSRF | ✅ โค้ด · ⏳ รอ Kelvin ใส่ client/secret |
| 6 | R2 รูปแนบ + สติกเกอร์ | ✅ โค้ด + test (miniflare) · ⏳ R2 ยังไม่เปิดบนบัญชี |
| 7 | Test | ✅ 107 ข้อผ่าน (สิทธิ์ 56 ข้อเดิมครบ + DO/WebSocket 13 + auth 11 + ยินยอมผู้ปกครอง 16 + security 6 + เฟส 1 8) |
| 8 | Preview workers.dev | ⏳ sandbox เข้า api.cloudflare.com ไม่ได้ → ตั้ง GitHub Actions แล้ว รอ secret |
| name | #esport-name: ชื่อ AaiixZ Arena + env production arena.aaiixz.com (ยังไม่ผูก) + cookie host-only + CSP/CORS | ✅ test 6 ข้อ |
| age | #esport-age: MIN_AGE 13 + ยินยอมผู้ปกครองไทย 13–19 + ถอน + ลบ 14 วัน | ✅ `migrations/0002_parental_consent.sql` + test 16 ข้อ |

### ที่เก็บข้อความถาวร: เลือก **DO SQLite** (ไม่ใช่ D1)
1. ข้อความ 1 ห้องอยู่ในที่เดียวกับ WebSocket → ส่ง/บันทึก/กระจาย ในคำขอเดียว ลำดับข้อความแน่นอน (DO ทำงานทีละคำขอ) และกันส่งซ้ำด้วย nonce ได้ง่าย
2. ไม่แย่งโควตาเขียนของ D1 (Free: 100k แถว/วัน ทั้งฐาน) — DO SQLite มีโควตาแยก · D1 เก็บแค่ `last_message_at` แบบหน่วงรวบ ≤ 1 ครั้ง/15 วินาที/ห้อง
3. ขยายตามจำนวนห้องได้เอง (ห้องละ DO) ไม่มีจุดคอขวดเดียว
ข้อเสีย: ค้นข้อความข้ามห้องไม่ได้ตรง ๆ (ยังไม่มีในแผน) · รายงาน/คิวรีวิวใช้ snapshot ที่เก็บใน D1 ตอนรายงาน

### ตัวส่งอีเมล (ฟรี) — แนะนำ **Resend** แผนฟรี
- ฟรี 3,000 ฉบับ/เดือน (100/วัน) API ง่าย (โค้ดรองรับแล้ว: secret `RESEND_API_KEY` + var `EMAIL_FROM`)
- ต้องยืนยันโดเมนผู้ส่ง (เพิ่ม DNS) ถึงจะส่งหาใครก็ได้ · ถ้ายังไม่มีโดเมน ใช้ได้แค่ส่งหาอีเมลเจ้าของบัญชี
- ทางเลือก: Brevo ฟรี 300 ฉบับ/วัน (ยืนยันอีเมลผู้ส่งได้โดยไม่ต้องมีโดเมน แต่ต้องเปลี่ยนโค้ดส่ง)
- `DEV_EMAIL_ECHO=1` แสดงลิงก์บนหน้าเว็บแทนส่งอีเมล — **ใช้ในเครื่องเท่านั้น ห้ามเปิดบน preview** (ใครก็ล็อกอินเป็นอีเมลใดก็ได้)

### อายุ / ยินยอมผู้ปกครอง (#esport-age · Kelvin ตัดสิน ง1 = ค, 1 ธ.ค. 2569 01:43)
- `MIN_AGE=13` ทุกโซน · `PARENTAL_CONSENT_TH_UNDER20=1` (เปิดเป็นค่าเริ่มต้น · ปิดได้ด้วย "0")
- โซนไทย 13–19: สถานะ `pending_consent` → ใช้ได้แค่ `/consent` (router บล็อก API อื่นด้วย 403 · roomAccess/DO ปฏิเสธ · ไม่มีโปรไฟล์สาธารณะ)
- Flow: วัยรุ่นกรอกอีเมลผู้ปกครอง (≤ 5 ครั้ง, เว้น 60 วิ) → ลิงก์ `/consent/parent?token=` → ยินยอม (ต้องตรงเวอร์ชันข้อความ) / ไม่ยินยอม (ลบบัญชีทันที)
- เก็บใน `parental_consents`: เวลา (`granted_at`), อีเมลผู้ปกครอง, เวอร์ชัน + ภาษาข้อความที่กด · token เก็บแค่ hash
- ถอนยินยอม: ลิงก์ `/consent/withdraw?token=` ในอีเมลยืนยัน → `suspended_at` + ลบ session + ตัด WebSocket ทุกห้อง
- ไม่ยินยอมใน 14 วัน → cron รายวัน (`17 3 * * *` UTC) ลบบัญชี: ข้อความใน DO, เซิร์ฟเวอร์ที่เป็นเจ้าของ, ทุกแถวใน D1
- ย้ายโซนออกจากไทยไม่พ้นการยืนยัน · โซนอื่นย้ายเข้าไทยตอนอายุ < 20 → ต้องยืนยัน
- โซนอื่น 13–17 = teen-by-default เหมือนเดิม
- **ข้อความยินยอม `src/consent/texts.ts` = ร่าง `draft-2026-12-01` (th/en) ต้องให้ทนายตรวจก่อนเบต้า** · เปลี่ยนข้อความ = เพิ่มเวอร์ชันใหม่

### ชื่อ / โดเมน (#esport-name · Kelvin เลือก 1 ธ.ค. 2569 01:56)
- ชื่อแอป **AaiixZ Arena** ทุกจุด (หน้าเว็บ, manifest PWA "Arena", title, อีเมลล็อกอิน/ผู้ปกครอง, ข้อความยินยอม) · repo ยังชื่อ esport-hub
- ข้อความยินยอมเปลี่ยนชื่อแอป = เวอร์ชันใหม่ `draft-2026-12-01-arena` (เวอร์ชันเดิมเก็บไว้)
- `wrangler.jsonc` → `env.production`: Worker `aaiixz-arena`, custom domain `arena.aaiixz.com`, D1 `aaiixz-arena`, `SITE_URL=https://arena.aaiixz.com` · **ยังไม่ผูกจริง** (deploy ผ่าน workflow "Deploy production" ที่ต้องกดเอง + พิมพ์ยืนยัน)
- cookie `__Host-eh_sid` / `__Host-eh_csrf` = host-only (ไม่มี `Domain=`) → ไม่ชนกับเกม AaiixZ บน aaiixz.com
- CORS: ตอบ `Access-Control-Allow-Origin` เฉพาะ origin ของ arena (production = SITE_URL เท่านั้น) · preflight origin อื่น = 403 · CSRF/WebSocket ตรวจ Origin เดียวกัน
- CSP หน้าเว็บ: `default-src 'self'`, `connect-src 'self' wss://arena.aaiixz.com`, `frame-ancestors 'none'` (ยังต้อง `'unsafe-inline'` สำหรับ Next) · API: `default-src 'none'`
- บัญชี AaiixZ Arena แยกจากบัญชีเกม aaiixz.com (คนละฐาน คนละ cookie) — เชื่อมบัญชีรอคำสั่ง

### ขั้นตอนผูก arena.aaiixz.com (Kelvin ทำ · ห้ามแตะ record อื่นของ aaiixz.com)
1. Cloudflare → Websites: ตรวจว่า zone `aaiixz.com` อยู่บัญชีเดียวกับ Workers (ถ้าไม่ใช่ แจ้ง DEV)
2. aaiixz.com → DNS → Records: ค้น `arena` ต้อง **ไม่มี** record ชื่อนี้ (ถ้ามี หยุดแล้วแจ้ง DEV — ห้ามลบเอง)
3. API token (ตัวเดียวกับ preview) เพิ่มสิทธิ์ Zone: Workers Routes Edit + DNS Edit โดย Zone Resources = **เฉพาะ aaiixz.com**
4. GitHub → esport-hub → Actions → "Deploy production (arena.aaiixz.com)" → Run workflow → พิมพ์ `arena.aaiixz.com`
5. ตรวจ: DNS มี record ใหม่ `arena` (Worker) แค่ตัวเดียว record อื่นเหมือนเดิม · เปิด https://arena.aaiixz.com ได้
6. Worker `aaiixz-arena` → Settings → Variables and Secrets: ใส่ `GOOGLE_*`, `DISCORD_*`, `RESEND_API_KEY` (แยกจาก preview) · OAuth redirect = `https://arena.aaiixz.com/api/auth/callback/google` และ `/discord`
7. อีเมล: Resend → Add domain `arena.aaiixz.com` → เพิ่มเฉพาะ record ที่ Resend ให้ (`resend._domainkey.arena`, `send.arena`) — ไม่แตะ MX/SPF ของ aaiixz.com
8. ถอนการผูก: Worker → Settings → Domains & Routes → ลบ custom domain (Cloudflare ลบเฉพาะ record ของ arena)

## เฟส 1 เทียบแผนทีละข้อ (#esport-p1 · 1 ธ.ค. 2569)
| # | ข้อในแผน | สถานะ | หน้า / ที่อยู่ |
| --- | --- | --- | --- |
| 5 | แชทสด Realtime: ส่ง แก้ ลบ แนบรูป สติกเกอร์ กำลังพิมพ์ ยังไม่อ่าน | ✅ | `/c/<room>` · DO `ChatRoom` (WebSocket) · ยังไม่อ่าน = จุดในรายการห้อง/DM (ขึ้นช้าได้ ≤ 15 วิ: รวบเขียน D1) |
| 6 | DM ตัวต่อตัว + กลุ่ม DM | ✅ | `/dm` (เลือกคนเซิร์ฟเวอร์เดียวกัน · กลุ่ม ≤ 10) · `/u/<id>` ปุ่มส่งข้อความ |
| 7 | เซิร์ฟเวอร์ + ห้องย่อย + ลิงก์เชิญ + บทบาท | ✅ | `/home` สร้าง/เข้าด้วยโค้ด · `/s/<id>` ห้อง (สร้าง/เปลี่ยนชื่อ/ลบ), ลิงก์เชิญ (จำกัดครั้ง/หมดอายุ/คัดลอก/ยกเลิก), สมาชิก (ตั้ง admin/ลด/เตะ), ตั้งค่า, ออก/ลบ · `/invite/<code>` |
| 8 | สติกเกอร์แพ็กฟรีชุดแรก (R2) | ✅* | แพ็ก Starter 12 ชิ้น (ออกแบบเอง SVG) เป็นไฟล์ static `public/stickers` — ไม่ต้องมี R2 · *R2 รอ Kelvin (โค้ดรองรับแพ็ก R2 แล้ว) |
| 9 | โซนประเทศ: เลือกตอนสมัคร เปลี่ยนได้ Discover กรองโซน | ✅ | onboarding · `/settings` เปลี่ยนโซน · `/discover?zone=` |
| 10 | วันเกิด, teen-by-default, รายงาน/บล็อก, คิวรีวิวแอดมิน | ✅ | รายงาน: ข้อความ (แตะข้อความ)/ผู้ใช้/เซิร์ฟเวอร์ · บล็อก: `/u/<id>`, เลิกบล็อกใน `/settings` · `/admin` คิวรีวิว + ซ่อนข้อความ |
| – | รูปแนบโดยไม่มี R2 | ✅ | เก็บใน SQLite ของห้อง (DO) ≤ 1 MB/รูป · client ย่อรูปเหลือ ≤ 1280px ก่อนส่ง · มี R2 เมื่อไรใช้ R2 อัตโนมัติ |
| – | ลดคำขอ + ตัวนับรายวัน | ✅ | ปิด prefetch ของลิงก์ทั้งหมด · manifest/ไอคอน/สติกเกอร์เป็น static · ไม่มี polling (WebSocket + reconnect แบบถอยเวลา) · typing ≤ 1 ครั้ง/3 วิ · read ≤ 1 ครั้ง/5 วิ · รูปแนบ cache 7 วัน · `/admin` แสดงคำขอวันนี้/14 วัน + ทั้งบัญชี (ถ้าตั้ง `CF_ANALYTICS_TOKEN`) |

## ขีดจำกัด Free ที่ต้องระวัง
- Workers: 100k คำขอ/วัน **ต่อบัญชี** (รวม Worker ทุกตัวและ Pages Functions ของ rrevx ถ้าอยู่บัญชีเดียวกัน) · **CPU 10 ms/คำขอ** — หน้า SSR ของ Next อาจเกินบางครั้ง (ยังไม่ได้วัดบน Workers จริง) ถ้าเกินบ่อยจะเห็น error 1102
- D1: อ่าน 5M แถว/วัน เขียน 100k แถว/วัน 5 GB · DO: 100k คำขอ/วัน เฉพาะแบบ SQLite · R2: 10 GB · GitHub Actions (private): 2,000 นาที/เดือน

## ตัดสินใจแทน (ให้ Kelvin ตรวจย้อนหลัง)
- branch `claude/nifty-maxwell-qs9pwk-cf` + PR ซ้อนบน PR #1 (base = branch ของ PR #1)
- API ทั้งหมดอยู่ใน Worker (`src/server/router.ts`) ไม่ใช่ Next route — test ได้ตรงบน workerd · หน้าเว็บ SSR เรียก services ผ่าน `pageCtx()`
- state ของ OAuth/PKCE เก็บใน D1 (ไม่ต้องมี secret ลงชื่อ cookie) · session token เก็บแค่ SHA-256
- ผูกบัญชีด้วยอีเมลเฉพาะที่ provider ยืนยันแล้ว · ลิงก์อีเมลใช้ได้ 15 นาที ครั้งเดียว · ขอได้ ≤ 5 ครั้ง/ชม./อีเมล
- DM 1:1 ที่มีอยู่แล้ว สมาชิกเปิดได้เสมอ (ถ้าบล็อกกัน อ่านได้แต่ส่งไม่ได้)
- ผู้ปกครองกด "ไม่ยินยอม" → ลบบัญชีทันที (ไม่รอครบ 14 วัน)
- ส่งข้อความ ≤ 15 ข้อความ/10 วินาที/คน · รูป ≤ 5 MB (jpg/png/webp/gif) · รูปแนบเปิดได้เฉพาะสมาชิกห้อง
- โค้ด Supabase/Netlify ลบออกจาก branch นี้ (PR #1 ยังอยู่) · โปรเจกต์ Netlify ไม่ได้แตะ

## รอ Kelvin
0. (ไม่บังคับ) ตัวนับคำขอทั้งบัญชี: สร้าง token สิทธิ์ **Account Analytics: Read** → ใส่เป็น Worker secret `CF_ANALYTICS_TOKEN` + var `CF_ACCOUNT_ID` (ไม่ใส่ = เห็นเฉพาะยอดของ Arena เอง)
1. **GitHub secrets** (repo esport-hub → Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (สิทธิ์: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Account Settings Read) · `CLOUDFLARE_ACCOUNT_ID`
2. **R2 (เงิน)**: เปิด R2 ใน dashboard อาจต้องผูกวิธีชำระเงินแม้ใช้ฟรี → Kelvin ตัดสิน · ถ้าเปิด สร้าง bucket `esport-hub-media` แล้ว CI ผูกให้เอง
3. **OAuth**: หลังได้ URL preview → Google/Discord redirect URI = `<URL>/api/auth/callback/google` และ `/discord` · ใส่ secret ใน Worker: `GOOGLE_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET`
4. **อีเมล**: สมัคร Resend ฟรี + ยืนยันโดเมน → secret `RESEND_API_KEY` + แก้ `EMAIL_FROM`
5. ทนายตรวจข้อความยินยอมร่าง (th/en) ก่อนเปิดเบต้า
6. ตั้ง default branch ของ repo เป็น `main` (เครื่อง DEV ตั้งไม่ได้)

## ขั้นต่อไป
- เฟส 1 ครบตามตารางด้านบน · รอกล่องเฟส 2
- เพิ่ม app_admins คนแรก (`wrangler d1 execute esport-hub --remote --command "INSERT INTO app_admins ..."`)
