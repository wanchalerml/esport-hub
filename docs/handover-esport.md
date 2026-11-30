# Handover — Esport Hub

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
| 7 | Test | ✅ 77 ข้อผ่าน (สิทธิ์ 56 ข้อเดิมครบ + DO/WebSocket 13 + auth 12) |
| 8 | Preview workers.dev | ⏳ sandbox เข้า api.cloudflare.com ไม่ได้ → ตั้ง GitHub Actions แล้ว รอ secret |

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

### ค่าตั้งอายุ (ข้อ ค ยังรอ Kelvin)
- `MIN_AGE=13` (wrangler vars) · `PARENTAL_CONSENT_TH_UNDER20=0` (ปิด) — เปิดแล้ว ผู้ใช้โซนไทยอายุ < 20 ได้สถานะ `required` และใช้ฟีเจอร์สังคมไม่ได้จนกว่าจะยืนยัน (ยังไม่มีหน้ายืนยัน)

## ขีดจำกัด Free ที่ต้องระวัง
- Workers: 100k คำขอ/วัน · **CPU 10 ms/คำขอ** — หน้า SSR ของ Next อาจเกินบางครั้ง (ยังไม่ได้วัดบน Workers จริง) ถ้าเกินบ่อยจะเห็น error 1102
- D1: อ่าน 5M แถว/วัน เขียน 100k แถว/วัน 5 GB · DO: 100k คำขอ/วัน เฉพาะแบบ SQLite · R2: 10 GB · GitHub Actions (private): 2,000 นาที/เดือน

## ตัดสินใจแทน (ให้ Kelvin ตรวจย้อนหลัง)
- branch `claude/nifty-maxwell-qs9pwk-cf` + PR ซ้อนบน PR #1 (base = branch ของ PR #1)
- API ทั้งหมดอยู่ใน Worker (`src/server/router.ts`) ไม่ใช่ Next route — test ได้ตรงบน workerd · หน้าเว็บ SSR เรียก services ผ่าน `pageCtx()`
- state ของ OAuth/PKCE เก็บใน D1 (ไม่ต้องมี secret ลงชื่อ cookie) · session token เก็บแค่ SHA-256
- ผูกบัญชีด้วยอีเมลเฉพาะที่ provider ยืนยันแล้ว · ลิงก์อีเมลใช้ได้ 15 นาที ครั้งเดียว · ขอได้ ≤ 5 ครั้ง/ชม./อีเมล
- DM 1:1 ที่มีอยู่แล้ว สมาชิกเปิดได้เสมอ (ถ้าบล็อกกัน อ่านได้แต่ส่งไม่ได้)
- ส่งข้อความ ≤ 15 ข้อความ/10 วินาที/คน · รูป ≤ 5 MB (jpg/png/webp/gif) · รูปแนบเปิดได้เฉพาะสมาชิกห้อง
- โค้ด Supabase/Netlify ลบออกจาก branch นี้ (PR #1 ยังอยู่) · โปรเจกต์ Netlify ไม่ได้แตะ

## รอ Kelvin
1. **GitHub secrets** (repo esport-hub → Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (สิทธิ์: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Account Settings Read) · `CLOUDFLARE_ACCOUNT_ID`
2. **R2 (เงิน)**: เปิด R2 ใน dashboard อาจต้องผูกวิธีชำระเงินแม้ใช้ฟรี → Kelvin ตัดสิน · ถ้าเปิด สร้าง bucket `esport-hub-media` แล้ว CI ผูกให้เอง
3. **OAuth**: หลังได้ URL preview → Google/Discord redirect URI = `<URL>/api/auth/callback/google` และ `/discord` · ใส่ secret ใน Worker: `GOOGLE_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET`
4. **อีเมล**: สมัคร Resend ฟรี + ยืนยันโดเมน → secret `RESEND_API_KEY` + แก้ `EMAIL_FROM`
5. อายุขั้นต่ำ/ยืนยันผู้ปกครอง (กฎหมาย)
6. ตั้ง default branch ของ repo เป็น `main` (เครื่อง DEV ตั้งไม่ได้)

## ขั้นต่อไป
- เฟส 1 UI เต็ม (DM, กลุ่ม DM, จัดการห้อง/บทบาท, สติกเกอร์, แนบรูป, รายงาน/บล็อก, คิวรีวิวแอดมิน) — API + DO พร้อมแล้ว
- แพ็กสติกเกอร์ฟรีชุดแรก (ต้องมี R2) · หน้า Discover แบบเต็ม · เพิ่ม app_admins คนแรก (`wrangler d1 execute esport-hub --remote --command "INSERT INTO app_admins ..."`)
