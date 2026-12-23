# Handover — AaiixZ Arena (repo esport-hub)

## สถานะ (1 ธ.ค. 2569 · #esport-cf)
ย้ายจาก Supabase/Netlify (PR #1) → **Cloudflare ทั้งหมด** ตามที่ Kelvin ยืนยัน · PR ใหม่ต่อจาก PR #1

| ข้อ | งาน | สถานะ |
| --- | --- | --- |
| 1 | Next.js บน Workers (`@opennextjs/cloudflare` + wrangler, custom entry `worker.ts`) | ✅ build ผ่าน · gzip 929 KiB (เพดาน Free 3 MiB) |
| 2 | D1: schema 16 ตาราง (Postgres → SQLite) + ตาราง auth 5 ตาราง | ✅ `migrations/0001_init.sql` |
| 3 | แทน RLS: `src/server/authz.ts` + `services/*` · ESLint ห้ามหน้า/route query ตรง | ✅ |
| 4 | Durable Object `ChatRoom` (SQLite + WebSocket Hibernation) 1 ตัว/ห้อง: ข้อความสด, presence, typing, ยังไม่อ่าน | ✅ |
| 5 | Auth ทำเอง: Google OAuth (state + PKCE) + ลิงก์อีเมล (Discord เอาออกแล้ว #esport-no-discord 1 ธ.ค. 2569) · cookie HttpOnly + CSRF | ✅ โค้ด · ⏳ รอ Kelvin ใส่ client/secret |
| 6 | R2 รูปแนบ + สติกเกอร์ | ✅ โค้ด + test (miniflare) · ⏳ R2 ยังไม่เปิดบนบัญชี |
| 7 | Test | ✅ 148 ข้อผ่าน (+ความปลอดภัย 17) · เดิม 131 (สิทธิ์ 56 ข้อเดิมครบ + DO/WebSocket 13 + auth 11 + ยินยอมผู้ปกครอง 16 + security 6 + เฟส 1 8 + โทร 13 + เกม/LFG/กิลด์ 11) |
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
6. Worker `aaiixz-arena` → Settings → Variables and Secrets: ใส่ `GOOGLE_*`, `RESEND_API_KEY` (แยกจาก preview) · OAuth redirect = `https://arena.aaiixz.com/api/auth/callback/google`
7. อีเมล: Resend → Add domain `arena.aaiixz.com` → เพิ่มเฉพาะ record ที่ Resend ให้ (`resend._domainkey.arena`, `send.arena`) — ไม่แตะ MX/SPF ของ aaiixz.com
8. ถอนการผูก: Worker → Settings → Domains & Routes → ลบ custom domain (Cloudflare ลบเฉพาะ record ของ arena)

## ⏭️ งานค้าง ส่งต่อแชท DEV ใหม่ (2 ธ.ค. 2569 · context แชทเดิมเต็ม)
สถานะ main = 33aeb99 (รวม #1–#11 + #13 โลโก้ #esport-merge-ok4 · 2 ธ.ค.) · **คิว: #esport-ui-icons (PR #14 รอ Kelvin) → #esport-anim-stickers (แพ็กฟรี Arena Hype + Vibes ~24 ตัว SVG+CSS ≤40 KB/ตัว · เล่นเมื่ออยู่บนจอ ~3 รอบ · reduced-motion นิ่ง · ≤3 กระพริบ/วิ · แท็บแพ็ก/ล่าสุด/ค้นหา 5 ภาษา · ห้ามตัวละคร/มีมมีเจ้าของ) → discordlike A..F → live-embed S → premium** · migration ล่าสุด 0010 · test 202 · ทุก PR แตกจาก main ล่าสุด migration ต่อ 0011 · ห้าม merge/deploy เอง (ต้อง #esport-merge-okN จาก Kelvin) · 5 ภาษา + 384px + test สิทธิ์/วัยรุ่น/บล็อก + E2E · Workers Free (วัด CPU/คำขอ) · อัปเดตไฟล์นี้ทุก PR · รายงาน items to "Esport Hub แผน" (วางที่: AaiixZ Arena แผน v5)

**#esport-discordlike (Kelvin 2 ธ.ค. 00:01 "ทำทั้งหมด") — แยก PR ตามลำดับ รายงาน #esport-discordlike-rA..rF**
- **PR-A Web Push**: VAPID (secret ใน Worker: `VAPID_PUBLIC_KEY` var + `VAPID_PRIVATE_KEY` secret + `VAPID_SUBJECT` mailto · บอก Kelvin วิธีสร้างด้วย `npx web-push generate-vapid-keys` ในเครื่องตัวเอง) · ขอสิทธิ์หลังผู้ใช้กดเท่านั้น · แจ้ง DM/กลุ่ม/@แท็ก/คำขอเพื่อน/สายเข้า · ห้องเซิร์ฟเวอร์ค่าเริ่มต้น = เฉพาะ @แท็ก · ปิดเสียงต่อแชท · ไม่แสดงรูป + ตั้งซ่อนข้อความบนจอล็อกได้ · ส่งรวบผ่าน DO alarm ≤ 50 subrequest/ครั้ง (ห้าม Queues) · ลบ subscription 404/410 · iPhone ต้องติดตั้งแอปก่อน (แจ้งใน UI)
- **PR-B** ตอบกลับ (อ้างข้อความ) · reaction อีโมจิ · @แท็ก (สมาชิกห้อง + @everyone/@here เฉพาะแอดมิน) · ปักหมุด (แอดมิน/คู่ DM) + รายการหมุด · แท็กคนที่บล็อกเรา/วัยรุ่นคนแปลกหน้า = ไม่แจ้ง
- **PR-C** ห้องเสียงเข้าออกได้ตลอด: รายชื่อใต้ชื่อห้อง (พูด/ปิดไมค์) · กดเข้าทันที · แถบค้างล่างจอ · เอาคนเงียบนานออก · SFU จริง (REALTIME_APP_* ตั้งแล้ว 2 ธ.ค. 00:06) · นับเพดาน GB เดิม · **เพิ่มสายในกลุ่ม DM ด้วย** (ตอนนี้กลุ่มยังโทรไม่ได้ · แชร์จอกลุ่ม DM ค้างมาจาก #esport-screenshare)
- **PR-D** กระทู้แตกจากข้อความ + ห้องฟอรัม (โพสต์หัวข้อ + แท็ก) · สิทธิ์ตามห้องแม่ · เก็บใน DO
- **PR-E** กิจกรรม: ปุ่ม "สนใจ" + จำนวน + แจ้งเตือนก่อนเริ่ม (cron รายชั่วโมงเดิม/DO alarm ไม่เพิ่ม trigger) · โพล 2–10 ตัวเลือก เดี่ยว/หลาย หมดเวลา ผลสด · ห้ามเงิน/รางวัลเงิน/พนัน
- **PR-F** ยศตั้งเอง (ชื่อ/สี/ลำดับ) + สิทธิ์ต่อห้อง/หมวด (เห็น/โพสต์/จัดการ/เข้าห้องเสียง) — ยศข้าม teen-by-default/บล็อก/18+ ไม่ได้ · หน้ากฎกลุ่มก่อนเข้า (กดยอมรับ บันทึกเวอร์ชัน) · ค้นหาข้อความ (FTS ใน DO ต่อห้อง + ค้นทั้งเซิร์ฟเวอร์จำกัด subrequest · ไม่คืนข้อความซ่อน/ห้องไม่มีสิทธิ์) · หมวดพับได้ + ลากเรียง · slowmode 5 วิ–6 ชม.
- เสร็จครบ: รัน `scripts/guide-shots.mjs` ใหม่ + เพิ่มหัวข้อคู่มือ (รวมแชร์จอ)

**#esport-live-embed PR-S (ทำต่อจาก PR-A) รายงาน #esport-live-embed-r1**
- เชื่อมช่อง: Twitch OAuth (ยืนยันเจ้าของ · ใช้ `TWITCH_CLIENT_ID/SECRET` ตัวเดียวกับหน้าเกม) · **YouTube: ห้ามขอ youtube.readonly** → ยืนยันเจ้าของด้วยรหัสสั้นในคำอธิบายช่องชั่วคราว ตรวจด้วย API key ฟรี (channels.list · secret `YOUTUBE_API_KEY`) · Google OAuth คง openid/email/profile เท่านั้น · TikTok = ลิงก์โปรไฟล์อย่างเดียว
- สถานะไลฟ์: Twitch EventSub webhook (stream.online/offline) + ตรวจลายเซ็น (`TWITCH_EVENTSUB_SECRET`) · YouTube ห้าม search API → วิธีประหยัด (เช่น RSS/feeds ของช่อง หรือ videos.list เฉพาะช่องที่เชื่อม ผ่าน cron เดิม ≤ 40 ภายนอก/รอบ) อธิบายในรายงาน
- ป้าย 🔴 ที่โปรไฟล์/รายชื่อสมาชิก/ห้องเซิร์ฟเวอร์ (แอดมินเลือกห้องประกาศ)/หน้าเกม · player ฝัง (parent=arena.aaiixz.com · CSP frame-src เฉพาะ player.twitch.tv + www.youtube-nocookie.com) · TikTok = ลิงก์ออก
- ความปลอดภัย: ป้ายไลฟ์ของวัยรุ่นเห็นเฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน · รายงานไลฟ์ได้ · ไม่โชว์ mature ให้วัยรุ่น · ยกเลิกเชื่อม = ลบโทเคนทันที · อัปเดตร่าง /privacy (Twitch/YouTube เป็นผู้รับข้อมูลเมื่อผู้ใช้เลือกเชื่อม · ข้อเท็จจริงเท่านั้น) + legal-pack
- Premium/Go Live ในแอป → ดู #esport-premium ด้านล่าง

**#esport-premium (เส้นเงิน · Kelvin #อนุญาต 2 ธ.ค. 00:13) — งานสุดท้ายของคิว ทำหลัง PR-S · PR แยก ห้ามรวม · รายงาน #esport-premium-r1**
- สเปกเต็ม: แผน https://claude.ai/artifact/45wM5GYmCqfpsWNoUoMcwv หัวข้อ "Premium"
- Arena Plus 59 บ/เดือน (ป้าย/กรอบ/แบนเนอร์/สีชื่อ/สถานะ · สติกเกอร์พิเศษ · กลุ่มแชท 25 คน · 1080p ในสาย โควตา 10 GB/เดือน = PREMIUM_VIDEO ต่อผู้ใช้) · Streamer Pack 299 บ = 100 ชม.-คนดู Go Live ในแอป ≤ 50 คนดู/ไลฟ์ (1080p นับ 2 เท่า · หมดแล้วหยุด ไม่ตัดเงินเพิ่ม) · Server Boost 99 บ/เดือน (ลิงก์เชิญสวย/แบนเนอร์/ห้องเสียงคุณภาพสูง · รูปเก็บ DO ไม่ใช้ R2) · ขายทั่วโลก ผู้ซื้อ ≥ 18
- กฎเส้นเงิน: `PREMIUM_SALES_ENABLED=0` บน production (ปุ่มซื้อซ่อน) · ทดสอบ Stripe test mode บน preview เท่านั้น · เปิดสิทธิ์จาก webhook ที่ตรวจลายเซ็นแล้วเท่านั้น + idempotent (event id ไม่ซ้ำ) · ห้ามเก็บเลขบัตร · ไม่มีเหรียญ/โทเคนโอนได้/กาชา · < 18 ซื้อไม่ได้ (ตรวจฝั่ง server) · ยกเลิกต่ออายุเองได้ง่าย · Premium ข้ามกฎความปลอดภัยไม่ได้ (teen-by-default/บล็อก/18+/relay) · key/secret อยู่ใน Worker secrets เท่านั้น
- **ทางรับเงิน (Kelvin ตัดสิน 2 ธ.ค. 00:22 "เชื่อมผ่าน Stripe" · KOOL #arena-premium-stripe) — แทนข้อความ "Managed Payments หรือ Bisedd" เดิม:**
  1. Stripe ของ HASHBX ตรง แบบเดียวกับ /delivery ลาวใน repo rrevx (Stripe Checkout คิดสกุลท้องถิ่น · บัตร) · **ไม่ใช้ MoR/Managed Payments** · บัญชี Stripe เดียวกับ rrevx/Bisedd → webhook Arena รับเฉพาะ `metadata.kind = arena_premium` ทิ้ง kind อื่นโดยไม่บันทึก + กันซ้ำด้วย event id
  2. ผู้ซื้อไทย: พร้อมเพย์ผ่าน Bisedd Pay API + บัตร Stripe · ใบกำกับ ABB ผ่าน Bisedd (HASHBX จด VAT แล้ว) · ต่างประเทศ: บัตร Stripe + ใบเสร็จ Stripe · **ยังไม่เปิด Stripe Tax** (เงิน = Kelvin ตัดสินก่อน)
  3. คงเดิม: `PREMIUM_SALES_ENABLED=0` · Stripe test mode เท่านั้น · Stripe secret Kelvin ตั้งเองใน Worker (ห้ามลงแชท/repo) · ทุก PR เงิน KOOL `#review` ก่อน merge · ห้าม merge/deploy เอง
  - test เพิ่ม: event ที่ kind ไม่ใช่ arena_premium ถูกทิ้ง (ไม่เปิดสิทธิ์/ไม่บันทึก)
- **เอกสาร/บัญชีผ่าน Bisedd (#esport-premium-bisedd · Kelvin 2 ธ.ค. 00:44 "ใช้ระบบ Stripe ผ่าน bisedd ได้เลย เชื่อมไว้แล้ว")**
  - Stripe ของ HASHBX เชื่อมกับ Bisedd org RREVX แล้วทั้งโหมดทดสอบและจริง → Bisedd ซิงก์การชำระเงินจาก Stripe แล้วออกเอกสารเอง · **Arena ไม่สร้างใบกำกับ/ใบเสร็จเอง และไม่เรียก API เอกสารของ Bisedd**
  - Checkout ต้องมีข้อมูลพอให้ Bisedd ออกเอกสาร: line item ชื่อแพ็กชัด ราคารวม VAT · Stripe เก็บอีเมลผู้ซื้อ · metadata `kind=arena_premium` + `plan` + arena user id เท่านั้น (ไม่ใส่ข้อมูลส่วนตัวเกินจำเป็น)
  - พร้อมเพย์ผ่าน Bisedd Pay API คงเดิม · ที่เหลือคงเดิม: `PREMIUM_SALES_ENABLED=0` · test mode · webhook กันซ้ำ event id + ทิ้ง kind อื่น (rrevx delivery ใช้บัญชีเดียวกัน) · KOOL `#review` + Kelvin สั่งก่อน merge
  - ตอนทดสอบ test mode: ตรวจว่ารายการขึ้นใน Bisedd โหมดทดสอบ (แชทแผนช่วยตรวจ)
- **ราคา/ชื่อรายการ/เลขเอกสาร (#esport-premium-bisedd-2 · Kelvin ตัดสิน 2 ธ.ค. 00:52) — แทนข้อ "สกุลท้องถิ่น/สกุลอื่น" ด้านบน:**
  - ราคาเป็น **THB อย่างเดียว** ทั้งไทยและต่างประเทศ (บัตรต่างประเทศจ่าย THB) · ไม่มีตัวตั้งค่าสกุลอื่น · หน้าซื้อแสดงราคาบาท (ภาษาอื่นแสดง "THB" + หมายเหตุว่าธนาคารผู้ออกบัตรแปลงค่าเงิน)
  - แยกรายได้ใน Bisedd ด้วยชื่อรายการ (แบบรายรับ Lumivara) → ชื่อ Stripe Product/line item ขึ้นต้น `AaiixZ Arena – ` ทุกตัว ชื่อคงที่ ไม่ใส่ชื่อผู้ใช้/เซิร์ฟเวอร์: `AaiixZ Arena – Arena Plus (1 เดือน)` · `AaiixZ Arena – Streamer Pack (100 ชม.-คนดู)` · `AaiixZ Arena – Server Boost (1 เดือน)` · พร้อมเพย์ผ่าน Bisedd Pay API ใช้ชื่อรายการเดียวกัน
  - **เลขเอกสาร: Arena ไม่ออก/ไม่แตะเลขเอกสารใด ๆ** ผู้ทำบัญชีออกเลขเองใน Bisedd
  - test เพิ่ม: ชื่อ line item ทุกแผนขึ้นต้น "AaiixZ Arena – " และไม่มีข้อมูลผู้ใช้ · currency = thb เสมอ · metadata มีแค่ kind/plan/user id
- test เส้นเงินครบ: webhook ลายเซ็นปลอม · ซ้ำ · คืนเงิน (ถอนสิทธิ์) · หมดอายุ · โควตาหมด · < 18 · flag ปิด · ห้าม merge/deploy เอง — ต้อง `#review` ผ่าน KOOL + Kelvin สั่ง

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

## เฟส 2 โทรเสียง/วิดีโอ (#esport-p2 · Kelvin อนุมัติ ง2 ง3 1 ธ.ค. 2569)
| # | งาน | สถานะ | ที่อยู่ |
| --- | --- | --- | --- |
| 1 | โทร 1:1 WebRTC P2P + TURN เฉพาะต่อตรงไม่ได้ · signaling ผ่าน DO ของ DM | ✅ ทดสอบจริงในเบราว์เซอร์ (ต่อตรง + ผ่าน TURN ด้วย coturn) | `DirectCall.tsx`, DO `onCall` |
| 2 | ห้องเสียงกลุ่มใน channel ผ่าน Cloudflare Realtime SFU | ✅ โค้ด + test (mock API) · ⏳ ยังไม่ได้ต่อ SFU จริง (รอ secret) | `VoiceRoom.tsx`, `services/calls.ts`, `calls/sfu.ts` |
| 3 | วิดีโอกลุ่มฟรี ≤ 360p, ≤ 8 จอ, simulcast · 720p/HD = flag พรีเมียม ปิดไว้ | ✅ จอที่ 9 ได้เสียงแต่ถูกปฏิเสธวิดีโอ (test) | `calls/config.ts` `PREMIUM_VIDEO_ENABLED=0` |
| 4 | แชร์จอกลุ่ม 720p/15fps | ✅ โค้ด (นับเป็น 1 จอใน 8) | `VoiceRoom.tsx` |
| 5 | สิทธิ์โทร = สิทธิ์ DM (teen-by-default) · pending/บล็อก/ระงับโทรไม่ได้ · ถอนยินยอม = ตัดสาย | ✅ test | DO `callAllowed` |
| 6 | มิเตอร์ GB ขาออก/วัน (Realtime + TURN) ใน /admin · เพดาน 100 GB/วัน, 3,000 GB/เดือน | ✅ | `calls/meter.ts`, `/admin` |
| 7 | ≥ 80% แจ้งแอดมิน (ครั้งเดียว/วัน, อีเมลถ้ามี Resend + แถบเตือนใน /admin) · ≥ 100% ปิดวิดีโอกลุ่มใหม่ถึงวันถัดไป (เสียงได้) | ✅ test | `checkMediaAlerts` (cron รายชั่วโมง + ตอนเปิดวิดีโอ) |
| 8 | signaling ผ่าน WebSocket เดิม ไม่มี polling · Workers Free | ✅ | cron เปลี่ยนเป็นรายชั่วโมง (24 คำขอ/วัน) |

### ข้อมูลที่วัดจริง (Chromium กล้อง/ไมค์จำลอง, เครื่อง DEV, 31.5 วินาทีต่อสาย, รวมสองทิศทาง)
| สาย | ไบต์ที่มิเตอร์บันทึก | ต่อชั่วโมง/สาย |
| --- | --- | --- |
| วิดีโอ 1:1 ต่อตรง 640×360 | 1.61 MB (p2p) | ≈ 0.18 GB (ไม่เสียเงิน: ไม่ผ่าน Cloudflare) |
| วิดีโอ 1:1 ผ่าน TURN (บังคับ relay, coturn ในเครื่อง) | 1.72 MB (turn_est) | ≈ 0.20 GB |
| เสียง 1:1 ต่อตรง | 0.19 MB (p2p) | ≈ 0.02 GB |
- ภาพจำลองนิ่งกว่ากล้องจริง → กล้องจริงสูงสุดตามเพดาน bitrate 500 kbps/ทิศ ≈ 0.45 GB/ชม./ทิศ
- SFU กลุ่ม (คำนวณ ยังไม่ได้วัด): 8 คนเปิดกล้อง (ดึงชั้นเล็ก 150 kbps) ≈ 8 × 7 × 150 kbps ≈ 3.8 GB/ชม./ห้อง · ห้องเสียง 10 คน ≈ 10 × 9 × 32 kbps ≈ 1.3 GB/ชม. → เพดาน 100 GB/วัน ≈ 26 ชั่วโมง-ห้องวิดีโอ 8 จอ

### รอ Kelvin (เงิน — เปิดเอง)
1. **Realtime SFU**: Cloudflare dashboard → Realtime → SFU → Create application → ได้ App ID + App Token
   → Worker (preview/production) → Settings → Variables and Secrets: `REALTIME_APP_ID` (Text) + `REALTIME_APP_SECRET` (Secret)
2. **TURN**: Realtime → TURN → Create TURN key → ได้ Key ID + API Token → Secret `TURN_KEY_ID` + `TURN_KEY_API_TOKEN`
3. ถ้าขั้น 1–2 ขอผูกบัตร/อัปเกรดแพ็กเกจ → **หยุด** แล้วตัดสินเอง (ฟรี 1,000 GB/เดือน แล้ว $0.05/GB · Workers ยังเป็น Free)
4. **แจ้งเตือนบิล $50 / $90**: dashboard → Manage Account → Notifications → Add → Billing → "Usage Based Billing" → เลือกบริการ Realtime/Calls → ตั้งเกณฑ์ 2,000 GB (≈ $50) และ 2,800 GB (≈ $90) ส่งเข้าอีเมล Kelvin (ชื่อเมนูอาจต่างเล็กน้อย — ยังไม่ได้ตรวจกับบัญชีจริง)
5. (แนะนำ) `CF_ANALYTICS_TOKEN` สิทธิ์ Account Analytics: Read + `CF_ACCOUNT_ID` → มิเตอร์ใช้ยอดเรียกเก็บจริงของ Cloudflare คู่กับยอดที่ client วัด (ใช้ค่ามากกว่า)

## เฟส 3 เกมยอดนิยม + หาทีม + กิลด์ Lumivara (#esport-p3)
| # | งาน | สถานะ | ที่อยู่ |
| --- | --- | --- | --- |
| 0 | มิเตอร์ GB ปลอมค่าไม่ได้: ไบต์ที่ client รายงาน ≤ บิตเรตรับสูงสุด × เวลาในสาย/ห้อง × จำนวนสตรีม (+25%) · มี `CF_ANALYTICS_TOKEN` → ตัดวิดีโอตามยอด Cloudflare (client = ตัวเตือน) | ✅ test | DO `addStats`, `meter.enforcementBytes` |
| 1 | `/games` อันดับต่อโซน: 60% กิจกรรมสมาชิก 7 วัน + 25% Twitch + 15% Steam · โซน > 5,000 คน สมาชิก 80% · น้ำหนักตั้งได้ `GAME_SCORE_WEIGHTS` | ✅ | `games/score.ts` (คำนวณตอนเปิดหน้า ไม่เขียน D1) |
| 2 | กำลังเล่น + เกมโปรด (`/settings`) · ผูกเซิร์ฟเวอร์กับเกม · นับข้อความ/คนเข้ากลุ่ม/LFG ต่อเกมต่อโซน (ข้อความรวบเขียนจาก DO ตอน alarm) | ✅ | `game_activity_daily` |
| 3 | Twitch Top Games + IGDB + Steam (ฟรี) → D1 · ไม่มี key = ข้อมูลสมาชิก + Steam ไม่ error | ✅ test (API จำลอง) | `games/ingest.ts` |
| 4 | cron รายชั่วโมงตัวเดิม · ภายนอกทั้งรอบ ≤ 40 (เกม ≤ 33) · **CPU ประมวลผลต่อรอบ ≈ 0.95 ms** (Node, `scripts/measure-cron-cpu.mjs`) | ✅ | `scheduled.ts` |
| 5 | `/g/<slug>`: กลุ่มยอดนิยมในโซน, หาทีม, กิจกรรม/ทัวร์นาเมนต์ (วันเวลาเท่านั้น), ปุ่ม "เข้ากลุ่มเกมนี้" | ✅ | |
| 6 | LFG: เกม/แรงก์/โซน/ภาษา/เวลา หมดอายุเอง (1–72 ชม.) · เข้าร่วม = DM ตาม canDm · รวมเป็นกลุ่ม DM · วัยรุ่นเห็นเฉพาะโพสต์ที่ DM ถึงได้ · โพสต์วัยรุ่นเห็นเฉพาะคนเซิร์ฟเวอร์เดียวกัน · รายงาน/บล็อก | ✅ test | `services/lfg.ts` |
| 7 | "เกมในเครือ AaiixZ" บน `/games` แยกจากอันดับ ติดป้าย · Lumivara เด่น · ลิงก์หน้าแรกเท่านั้น (ตัด path ทิ้ง) · ไม่มีลิงก์เติม Gold ทั้งวัยรุ่น/ผู้ใหญ่ | ✅ test | `affiliateHome` |
| 8 | แม่แบบ "กิลด์ Lumivara" (ประกาศเฉพาะแอดมิน/แชท/หาปาร์ตี้/ห้องเสียง) · ลิงก์ HMAC จากเกม `/link/lumivara` · สเปกฝั่งเกม `docs/lumivara-link.md` | ✅ test | `services/guild.ts` |

### รอ Kelvin (เฟส 3)
1. **Twitch developer app (ฟรี)**: https://dev.twitch.tv/console → Register Your Application (Name: AaiixZ Arena, OAuth Redirect URL: `https://localhost` — ไม่ได้ใช้ล็อกอิน, Category: Website Integration, Client Type: Confidential) → ได้ Client ID + New Secret
   → Worker → Settings → Variables and Secrets: `TWITCH_CLIENT_ID` + `TWITCH_CLIENT_SECRET` (Secret) — ใช้ทั้ง Twitch และ IGDB
2. **`LUMIVARA_LINK_SECRET`**: สุ่มยาว ≥ 32 ไบต์ ใส่เป็น Secret ใน Worker ของ Arena และในเซิร์ฟเวอร์เกม Lumivara (ค่าเดียวกัน)

## ชุดความปลอดภัยก่อนเบต้า — ประตู B (#esport-safety)
เช็กลิสต์เต็ม + สถานะ + รายการทนาย: **`docs/gate-b-checklist.md`**
- 0a `/games`: CPU คำนวณคะแนน ≈ 0.075 ms/คำขอ (1 โซน 300 เกม) + cache ผลต่อโซน 10 นาที (Cache API ไม่เขียน D1)
- 0b ลิงก์กิลด์: nonce ใช้ครั้งเดียว (payload v2) · สมาชิกที่ถูกแบนเข้าผ่านลิงก์ไม่ได้
- migration 0006 · test เพิ่ม 17 ข้อ (`test/safety.test.ts`) รวม 148
- **#esport-safety-fix (migration 0007, test รวม 152):** CSAM Tool เปิดแล้ว → ทางเลือก A (`MEDIA_CAPABILITY_URLS=1`) + `BETA_MODE=1` เป็นค่าเริ่มต้น production (`keep_vars: true` กัน deploy ทับตัวแปรใน dashboard) ·
  ข้อมูลจราจรตัด UA เหลือ user id/IP/source port (`TRAFFIC_PORT_HEADER` ถ้าตั้ง)/เวลา + append-only (trigger) · super admin จาก `SUPER_ADMIN_EMAILS` (อีเมลยืนยันแล้ว + audit) ·
  PDPA: `room_history` จำห้องที่ออก/ถูกเตะ/ถูกแบน/ออกกลุ่ม DM/ห้องถูกลบ (ก่อนลบห้องอ่านรายชื่อผู้เขียนจาก DO) → ดาวน์โหลด/ลบข้อความครบ · ไฟล์ดาวน์โหลดมีแต่ข้อความเรา + ชื่อห้อง/เวลา
  · หลัง deploy จริง: ตรวจ `/m/*` ได้ `cf-cache-status: HIT` และถูกสแกน ถ้าไม่ → ทางเลือก B (รอ Kelvin อนุมัติ R2)

## คู่มือในแอป (#esport-guide · Kelvin 1 ธ.ค. 2569 23:54)
- `/help` (ไม่ต้องล็อกอิน): สารบัญ + 11 หัวข้อ 21 ขั้น มีรูปทุกขั้น · ทางเข้า: ปุ่มบนสุดใน Settings · หน้าว่างแชท/เพื่อน · ลิงก์หน้า login
- โครง `src/guide/topics.ts` · ข้อความ `src/guide/text/<locale>.ts` (zh/ko/lo = MACHINE DRAFT) · รูป `public/guide/<locale>/<topic>-<n>.webp` (static ≤ 60KB/รูป ไม่นับขนาด Worker)
- UI เปลี่ยน → ถ่ายรูปใหม่: `scripts/guide-shots.mjs` (ข้อมูลสมมติใน DB แยก `--persist-to` · QR เบลอ · ลิงก์แทนด้วยตัวอย่าง · ไฮไลต์ปุ่มด้วยกรอบแดง) · test เช็กรูปครบทุกหัวข้อทุกภาษา

## กลุ่มสนทนา (#esport-group-chat · Kelvin ถาม 1 ธ.ค. 2569 23:49)
- ✎ หน้าแรก → `/new` (กลุ่มใหม่ · เพิ่มเพื่อน · รายชื่อเพื่อน) → `/new/group` ติ๊กเพื่อน 2–9 คน + ชื่อ → สร้าง → เข้าแชทกลุ่มทันที
- ⋯ ในแชทกลุ่ม (`GroupMenu.tsx`): สมาชิก (คนสร้างเอาออกได้ · รายงานรายคน) · เพิ่มเพื่อน (≤10) · เปลี่ยนชื่อ · ออกจากกลุ่ม
- กฎ (`services/dm.ts`): เพิ่มได้เฉพาะคนที่ DM ถึงได้ · กลุ่มที่มีผู้เยาว์ ทุกคู่ที่มีผู้เยาว์ต้อง DM ถึงกันได้ (`group_minor_protected`) · ≤10 (`group_full` + แนะนำสร้างเซิร์ฟเวอร์) · สร้างกลุ่ม/วัน 10 (บัญชีใหม่ 2) · เอาออก/ออก = บันทึก room_history
- สถานะ: PR จาก main (branch `claude/nifty-maxwell-qs9pwk-groups`) · รอ Kelvin merge

## ปุ่มติดตั้งแอป (#esport-install · Kelvin 1 ธ.ค. 2569 23:42)
- `src/components/Install.tsx` + `src/lib/install.ts`: เก็บ beforeinstallprompt ตั้งแต่โหลดหน้า (import ผ่าน RegisterSW) · แถบบน /home (ปิดได้ จำ 7 วันใน localStorage) · ไอคอน 📲 ใน header หลังล็อกอิน · แถวใน /settings (แสดงเสมอ)
- Android/Chrome/Edge/Samsung = prompt() · iPhone/iPad Safari = คำแนะนำ แชร์ → เพิ่มไปยังหน้าจอโฮม · LINE/Facebook/Messenger/IG/TikTok in-app = ให้เปิดใน Chrome/Safari + ปุ่มคัดลอกลิงก์ · ติดตั้งแล้ว (standalone/appinstalled) = ซ่อน · ไม่มีในหน้า login/onboarding
- ไอคอนแอป (#esport-icon): ต้นฉบับ `public/icons/arena-icon.svg` (พื้น #0e1016 เต็ม · เนื้อหาใน 69% กลาง = maskable ปลอดภัย) → `python3 scripts/make-icons.py` (Chromium ของ Playwright แปลง SVG + ตรวจวงปลอดภัยอัตโนมัติ) สร้าง icon-192/512/512-maskable, apple-touch-icon 180, icon-48, favicon-32, `public/favicon.ico` (16/32/48) · เปลี่ยนไอคอนแล้วถ่ายรูปคู่มือ install-1/2 ใหม่ด้วย `scripts/guide-shots.mjs`
- โลโก้ในแอป (#esport-logo · Kelvin อนุมัติ 2 ธ.ค. 00:31): `<Logo>` (`src/components/Logo.tsx`, ค่าใน `src/lib/logo.ts`) ใช้ `/icons/arena-icon.svg` alt "AaiixZ Arena" · อยู่ใน Header (/, /login, /onboarding, /help, consent, waitlist) + hero ของ / /login /onboarding /help + header แอป (/home และทุกแท็บเมนูหลัก, กดกลับ /home) + แถบ/แผ่น/แถวติดตั้งแอป · อีเมลล็อกอินเป็น HTML+text รูป `<origin>/icons/icon-192.png` (PNG เพราะอีเมลไม่แสดง SVG · ไม่มีรูปโดเมนอื่น) · test `test/logo.test.ts`
- **โลโก้ธงทัพโรมัน (#esport-logo-banner · Kelvin อนุมัติ 2 ธ.ค. 01:37 · แทนโลโก้ A+วงแหวน)**: วาดเวกเตอร์เอง `python3 scripts/make-logo.py` → `public/icons/arena-icon.svg` (ใหญ่ ธงกินกรอบ) · `arena-icon-maskable.svg` (ใหญ่ ในวงปลอดภัย 80%) · `arena-icon-md.svg` (ธง+คาน+A+พู่ ไม่มีพวงมาลัย/เสา) · `arena-icon-sm.svg` (ธงเต็มกรอบ+ขอบทอง+A) → `python3 scripts/make-icons.py` สร้าง PNG/favicon ครบชุด + `logo-email.png` · `<Logo>` เลือกระดับตามขนาด (`logoSrc`: ≥96 ใหญ่ · 24–95 กลาง · <24 เล็ก) · ภาพเทียบ `docs/review/logo-banner/`
- ไอคอน UI (#esport-ui-icons · Kelvin 2 ธ.ค. 00:36): ไอคอนเส้น Lucide v0.460.0 (ISC/MIT) ฝัง inline ใน `src/lib/icon-data.ts` (คัดเฉพาะที่ใช้ · ไม่มีโดเมนอื่น) · `<Icon>` / `<IconButton>` / `iconButtonProps` กลางที่ `src/components/Icon.tsx` (ไอคอน aria-hidden · ปุ่มบังคับ label = aria-label + title จาก i18n) · สไตล์ `.ibtn-glass/accent/danger/ok` กลม 44px glass ม่วง→ฟ้าอมม่วง glow ตอน hover/active · เมนูล่างแท็บที่เลือกมีเส้นเรืองแสง · ไม่มีแอนิเมชันวน · prefers-reduced-motion ปิด transition · คู่มือใช้ `{phone}` ในข้อความ → แสดงไอคอนจริง (`src/guide/icons.ts`) · ห้ามใช้อีโมจิเป็นไอคอนปุ่ม (test `test/ui-icons.test.ts`) · ภาพก่อน/หลัง `docs/review/ui-icons/`
- ไอคอนวิดีโอ/กล้อง (#esport-ui-icons-fix1 · Kelvin เลือก 2 ธ.ค. 01:55 "วิดีโอ ข + กล้อง ข"): ออกแบบเอง `video-call` (กล่องมนไม่เติม + คลื่น 2 เส้น) `camera-phone` (กล้องมือถือมน ไม่มีหัวนูน เลนส์ใหญ่ + จุดแฟลช) + `phone-d` `send-d` `sticker-d` เส้น 2px ปลายมนชุดเดียวกัน ใน `src/lib/icon-data.ts` · เปลี่ยนที่ `src/lib/icon-style.ts` · ภาพก่อน/หลัง `docs/review/ui-icons/video-camera-before-after.webp`
- ทุกอุปกรณ์ (#esport-responsive · Kelvin 2 ธ.ค. 00:57): `<MainNav>` ไฟล์เดียว = เมนูล่าง <1024 / แถบซ้าย ≥1024 (CSS ล้วน) · /home ≥768 = รายการ + แผงว่าง · ห้องแชท `room-shell`: ≥768 รายการแชทซ้าย (`ChatPane` โหลด /api/chats เฉพาะจอกว้าง มือถือไม่ยิงเพิ่ม) · ≥1024 + แถบเมนู · ≥1440 + แผงสมาชิก/รายละเอียด · ข้อความ/ช่องพิมพ์กว้างสุด 860px · ช่องพิมพ์ textarea (คอม Enter ส่ง Shift+Enter ขึ้นบรรทัด · จอสัมผัส Enter = ขึ้นบรรทัด · ไม่ส่งระหว่าง IME) · Esc ปิดเมนู (`useEscape`) · คลิกขวา/Enter ที่ข้อความเปิดเมนูข้อความ · `--vvh` จาก visualViewport + `interactive-widget=resizes-content` คีย์บอร์ดไม่บัง · safe-area ทุกด้าน · input ≥16px · ปุ่ม ← ใช้ history.back เมื่อมาจากหน้าในแอป (`BackLink` + `NavTracker`) · skeleton นิ่ง (`loading.tsx`) · **E2E ถาวร** `pnpm e2e` (`playwright.config.ts`, `e2e/`): 9 ขนาดจอ × 5 ภาษา × Chromium/WebKit/Firefox ใน CI job `e2e` (เครื่อง DEV รันได้แค่ Chromium) · ภาพก่อน/หลัง `docs/review/responsive/`
- สติกเกอร์เคลื่อนไหว (#esport-anim-stickers · Kelvin 2 ธ.ค. 00:37): แพ็กฟรี Arena Hype 12 + Vibes 12 ตัวละคร "Volt" ออกแบบเอง (ก้อนม่วง + เสาสายฟ้าเหลือง) · สร้างด้วย `python3 scripts/make-stickers.py` → `public/stickers/{hype,vibes}/<name>.svg` + `still/` · SVG+CSS เล่น 3 รอบ รอบละ 1–3 วิ แล้วหยุดเอง · reduced-motion = นิ่ง (ในไฟล์ + ฝั่ง client) · migration `0011_anim_stickers.sql` (คอลัมน์ `stickers.animated`) · `StickerImg` เริ่มเล่นเมื่ออยู่บนจอ (IntersectionObserver) แตะเล่นใหม่ (`?p=n`) · `StickerPicker` แท็บแพ็ก + ใช้ล่าสุด (localStorage) + ค้นหา 5 ภาษา (`src/stickers/keywords.ts`, zh/ko/lo machine draft) · ตัวอย่างเคลื่อนไหวตอน hover/กดค้าง · ข้อความเก็บแค่ sticker id · แพ็กพิเศษ Arena Plus = งาน premium · ภาพรวม `docs/review/stickers/all-24.webp`
- ตัวเลือกเกม (#esport-games-picker · Kelvin 2 ธ.ค. 01:36): `<GamePicker>` ชุดเดียว (`src/components/GamePicker.tsx`) ใช้ที่ กำลังเล่น/เกมโปรด (/settings) + ผูกเซิร์ฟเวอร์กับเกม · ข้อมูล `GET /api/games/picker?zone=` (`pickerCatalog`: เกมจริงทั้งหมด + 12 อันดับโซน · ไม่ส่งรูปปก) · กติกาเกมจริง `src/server/games/catalog-rules.ts` (`REAL_GAME_SQL` = มี IGDB id/เกมเริ่มต้น g-*/เกมในเครือ + denylist หมวด Twitch ที่ไม่ใช่เกม) ใช้ทั้งแคตตาล็อก/ค้นหา/อันดับ /games + cron ไม่เพิ่มหมวดที่ไม่ใช่เกม · migration `0012_games_picker.sql` (`games.aliases` ชื่อย่อ + Honkai: Star Rail, TFT) · ไอคอนเกม = ตัวอักษร+สีตามแนว (ไม่โหลดรูปโดเมนอื่น · ถ้าอยากได้ปกจริง: cache ปกผ่าน Worker ตัวเองตอน cron = นับคำขอ/พื้นที่ ต้องคุยก่อน)
- ตั้งค่าโปรไฟล์ (#esport-profile · Kelvin 2 ธ.ค. 01:36): /settings = รายการหัวข้อ (โปรไฟล์ · เกม · ความเป็นส่วนตัว · การแจ้งเตือน · ภาษา/โซน · บัญชี · ความปลอดภัย) → `/settings/[section]` (คอม ≥1024 แถบหัวข้อซ้าย) · `services/profile-settings.ts` + migration `0013_profile.sql` (bio/สถานะหมดอายุ/แบนเนอร์สำเร็จรูป/avatar_mode/username_changed_at/ค่าความเป็นส่วนตัว + ตาราง `avatars` (≤200KB ใน D1 · URL ลับ `/m/a/<token>` cache สาธารณะ = สแกน CSAM แบบรูปแนบ) + `game_handles`) · @username 1 ครั้ง/30 วัน · ชื่อแอบอ้างห้าม (`isReservedName`) · ข้อความโปรไฟล์ผ่านตัวกรองคำหยาบ+ลิงก์ดำ · ผู้เยาว์บังคับ "เฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน" · ปิดแสดงออนไลน์ → Worker ส่ง `x-eh-hidden` ให้ DO ไม่ใส่ในรายชื่อออนไลน์ · รายงานผู้ใช้เก็บ snapshot โปรไฟล์ · PDPA export มีข้อมูลใหม่ครบ (รูปเป็น base64) · ลบบัญชี = CASCADE · การแจ้งเตือน = ที่วางของ push (PR-A) · แถวใหม่ใน docs/legal-review-pack.md
- **แจ้งเตือน push (#esport-discordlike PR-A)**: ทำเองด้วย WebCrypto `src/server/push/webpush.ts` (aes128gcm RFC 8291 + VAPID ES256 · ส่งได้เฉพาะ FCM/Mozilla/Apple/Windows) · `services/push.ts` (ลงทะเบียน ≤10 อุปกรณ์/คน · ซ่อนข้อความบนจอล็อก · ปิดเสียงต่อแชท · ผู้รับ: DM/กลุ่มทุกข้อความ · ห้องเซิร์ฟเวอร์เฉพาะ @username ที่เข้าห้องได้ · ตัดบล็อก/วัยรุ่นถูกคนแปลกหน้าแท็ก/คนที่เปิดห้องอยู่) · DO ChatRoom มี `push_outbox` + alarm 1.5 วิ ส่ง ≤40/รอบ (alarm เดียวรวมกับ flush 15 วิ) · สายเข้า = push urgent TTL 30 วิ · คำขอเพื่อน = ส่งตรง ≤5 · 404/410 ลบ subscription · migration `0014_push.sql` · หน้า /settings/notifications (ขอสิทธิ์หลังกดเท่านั้น · iPhone ต้องติดตั้งแอปก่อน) · ปุ่มกระดิ่งหัวแชท (DM จอแคบอยู่ในเมนู ⋯) · **คีย์: Kelvin สร้างเองในเครื่อง `npx web-push generate-vapid-keys` → ตั้ง `VAPID_PUBLIC_KEY` (var), `VAPID_SUBJECT` (var เช่น mailto:...), `VAPID_PRIVATE_KEY` (secret) ใน Worker · ไม่ตั้ง = ปิด push ไม่ error**
- **แปลภาษาในแชท (#esport-translate · Kelvin 2 ธ.ค. 11:03)**: ปุ่ม "แปล" ใต้ข้อความภาษาอื่น (ตรวจภาษาจากตัวอักษร `src/lib/translate-text.ts` ไม่เสียโควตา) + สวิตช์แปลอัตโนมัติต่อแชท (ค่าเริ่มต้นใน /settings/language · เก็บในเครื่อง) · ลำดับ: Translator API ในเบราว์เซอร์ (on-device · รอ ≤2 วิ) → Worker `POST /api/rooms/:room/translate` → DO `translateMessage` (ตรวจสิทธิ์อ่านห้อง · cache ตาราง `translations` ใน DO ต่อข้อความ+ภาษา · ซ่อน/แก้/ลบผู้เขียน = ลบคำแปล · ตัวกรองคำหยาบ/ลิงก์ดำกับคำแปล) → Workers AI `@cf/meta/m2m100-1.2b` (binding `AI` ใน wrangler.jsonc) · ไม่แปล @mention/ลิงก์/อีโมจิ/ชื่อเกม (ตัวยึด [[n]]) · โควตา: ฟรี 10,000 neurons/วัน ทั้งบัญชี · ≥80% หยุดอัตโนมัติ · 100% แจ้งสุภาพ · ≤500 ตัวอักษร · ≤200 ครั้ง/คน/วัน · มิเตอร์ใน /admin · migration `0015_translate.sql` (ตัวนับเท่านั้น) · **dev/E2E ใช้ `node scripts/wrangler-local.mjs` → wrangler.local.jsonc (ตัด ai binding) + `AI_MOCK=1`** เพราะ AI binding ใน dev ต้องต่อ remote+token
- **แนบไฟล์ทั่วไป (#esport-files · Kelvin 2 ธ.ค. 15:14)**: ปุ่มคลิปหนีบข้างกล้อง + ลากวางบนคอม · แถบ progress + ยกเลิก (XHR abort) · การ์ดไฟล์ (ไอคอนตามชนิด ชื่อ ขนาด วันหมดอายุ ปุ่มดาวน์โหลด · ไฟล์คนอื่นเตือนก่อนเปิด) · `POST /api/files?room=&name=` → ตรวจชนิดจาก magic bytes (`src/server/files/detect.ts`: pdf txt csv docx xlsx pptx mp3 m4a · zip อ่าน central directory · ห้ามมาโคร vbaProject/ไฟล์แฝง/exe ปลอม/html-svg ใน txt/zip ธรรมดา) → ชื่อผ่านตัวกรองคำหยาบ → เพดาน `FILE_MAX_MB`=5 (สูงสุด 25) · `FILE_DAILY_MB`=50/คน/วัน · อายุ `FILE_TTL_DAYS`=90 → เก็บใน DO ห้อง (ตาราง `files` + `file_chunks` ≤1 MB/chunk · ไม่ใช้ R2) · `GET /api/files/<key>` สมาชิกห้องเท่านั้น · attachment + nosniff + CSP sandbox + no-store · บัญชี <24 ชม. ส่งไม่ได้ (`new_account_files`) · ผู้เยาว์รับไฟล์เฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน (การ์ดซ่อน + server 403) · เจ้าของปิดแนบไฟล์รายห้อง (`channels.allow_files` ใน Moderation) · ซ่อนข้อความ/ลบผู้เขียน/หมดอายุ (alarm เดิม) = ลบเนื้อไฟล์ คงชื่อ/ขนาดไว้กับข้อความ (คิวรีวิว) · ส่งออกข้อมูลมีรายการไฟล์+ลิงก์ · มาตรวัดพื้นที่รวมใน /admin เทียบ 5 GB ฟรี (`file_storage` ประมาณการ) · migration `0016_files.sql` (เพิ่มคอลัมน์/ตาราง ไม่แก้ข้อมูล) · **ไม่มีสแกนไวรัสฟรีบน Workers** · รายงานไฟล์ = รายงานข้อความ (ปุ่มเดิม)
- **สายถึงคนที่ไม่ได้เปิดแอป + ออนไลน์ตรงจริง (#esport-call-offline · Kelvin 2 ธ.ค. 17:01)**: สาเหตุ "They don't have the app open" = DO ห้อง DM ส่งสายได้เฉพาะ socket ที่เปิดห้องนั้นอยู่ (คู่สายอยู่หน้าอื่น/ปิดแอป = `peer_offline` ทันที) + socket ของแอปที่พักหลัง (TCP ยังไม่ขาด) ยังนับออนไลน์ · แก้: (1) ไม่ตัดทันที — สายเรียก ≤30 วิ (server ตัด 45 วิ) · push สายเข้าส่งทันที (ไม่รอรวบ 1.5 วิ) ถ้ามีอุปกรณ์ · ฝั่งโทรเห็น "ยังไม่ได้เปิดแอป — ส่งแจ้งเตือนแล้ว/ยังไม่เปิดแจ้งเตือน" · DO เขียน `call_invites` ให้หน้าอื่นในแอปเด้งแถบ "X กำลังโทรหาคุณ" (`GET /api/calls/incoming` ทุก 15 วิ เฉพาะตอนจอเปิด + เครื่องที่ยังไม่เปิดแจ้งเตือน) · เปิดห้อง = DO ส่งหน้ารับสายทันที · ไม่รับ/วาง/ปฏิเสธ = การ์ดในแชท (`messages.call` ใน DO) + ปุ่มโทรกลับ (2) heartbeat ping 25 วิ (DO ตอบอัตโนมัติ `setWebSocketAutoResponse` ไม่ปลุก DO) · socket เงียบ > 75 วิ = ไม่นับออนไลน์/ไม่ส่งสายไป · แอปซ่อน > 60 วิ = ปิด socket · กลับมา/online/pageshow = ต่อใหม่ทันที (3) หัวแชท DM 1:1 = "ออนไลน์" / "เห็นล่าสุด …" (Intl ตามภาษา · `profiles.last_seen_at` อัปเดตตอนเปิดแชท ≤1 ครั้ง/5 นาที · ปิดแสดงออนไลน์ = ไม่แสดง) · กลุ่ม/ห้องนับออนไลน์ไม่รวมตัวเอง · migration `0017_call_ring.sql` (เพิ่มคอลัมน์/ตาราง) · กฎผู้เยาว์/บล็อก/relay เดิม (ตรวจตอน invite+accept)

## เพดานสมัครต่อ IP + Waitlist (#esport-signup-cap · 1 ธ.ค. 2569)
- **ถอดเพดานสมัครต่อ IP แล้ว** (#remove-signup-cap Kelvin 23:54 10 ธ.ค. 2569 · CGNAT มือถือลาว) — `SIGNUP_PER_IP_DAY` ไม่ใช้แล้ว · ไม่มีการกั้น
- ยังเก็บ sha256(IP) + เวลา ใน `signup_ips` (migration 0010) เป็นสถิติดูอย่างเดียว ไม่ผูกบัญชี · cron ลบเกิน 2 วัน · ข้อความ `signup_ip_limit` คงไว้ (ลิงก์เก่า)
- BETA_MODE=0: ซ่อนลิงก์ Waitlist (หน้าแรก/login) · /waitlist = 404 · POST /api/waitlist = waitlist_closed

## เพื่อน + แชทแบบ WhatsApp (#esport-friends · Kelvin 1 ธ.ค. 2569)
- หน้าแรก /home = รายการแชท (DM + กลุ่ม DM + ห้องแรกของทุกเซิร์ฟเวอร์ + ห้องที่ปัก 📌) เรียงข้อความล่าสุด · ค้นหา · ปุ่มลอยแชทใหม่ · ว่าง = ปุ่มเพิ่มเพื่อน · รีเฟรชทุก 20 วิ
  - ข้อความล่าสุด/เวลา = `channels|dm_threads.last_preview/last_author` (DO เขียนพร้อม last_message_at หน่วงรวบ 15 วิ · ลบข้อความ/ลบบัญชี = ล้างตัวอย่าง)
- เมนูล่าง: แชท · เพื่อน · เซิร์ฟเวอร์ (/servers + Discover) · เกม · ตั้งค่า (+ ลิงก์แอดมิน) · /dm → /home
- เพื่อน (`services/friends.ts`, migration 0009): ค้น @username · ลิงก์ส่วนตัว `/f/<token>` + QR (qrcode-generator ในเครื่อง · สแกนด้วย BarcodeDetector หรือแอปกล้อง) · คำขอ ส่ง/รับ/ปฏิเสธ/ยกเลิก · รับแล้วเปิดแชททันที · เพื่อน = DM + โทรได้ (canDm)
- ผู้เยาว์: ไม่ปรากฏในการค้น · คู่ที่มีผู้เยาว์ = เฉพาะลิงก์/QR ของอีกฝ่าย หรือเซิร์ฟเวอร์เดียวกัน · รอยินยอม = เพิ่มไม่ได้ · relay ตามเดิม
- กันสแปม: 20/วัน (ใหม่ 5) · ถูกปฏิเสธส่งซ้ำได้หลัง 30 วัน · /settings ใครส่งคำขอได้ (ทุกคน/เซิร์ฟเวอร์เดียวกัน/ไม่มีใคร) · บล็อก = เลิกเพื่อน + ยกเลิกคำขอ
- แชท: bubble ซ้าย/ขวา · เวลา + ✓ ส่งแล้ว / ✓✓ อ่านแล้ว (DM 1:1 · broadcast `read`) · เมนู ⋯ ดูโปรไฟล์/เลิกเพื่อน/บล็อก/รายงาน

## 5 ภาษา (#esport-i18n · Kelvin 1 ธ.ค. 2569)
- locale: th · en · zh-Hans · ko · lo — ไฟล์ละภาษา `src/i18n/locales/*.ts` (t + u) · โหลดด้วย dynamic import เฉพาะภาษาที่ใช้ (`src/i18n/load.ts`) · Worker gzip ~1.16 MiB
- เลือกภาษา: ตัวเลือกใน header ทุกหน้า (รวม login/onboarding) + /settings → cookie `lang` + `profiles.locale` (migration 0008) · ล็อกอินอุปกรณ์ใหม่ได้ภาษาเดิม · ครั้งแรก: Accept-Language → โซน (onboarding)
- ฟอนต์ระบบ + fallback Noto Sans Lao/SC/KR (ไม่โหลดภายนอก) · ไทย/ลาว line-height 1.7 · manifest PWA ตามภาษา (`/manifest.webmanifest` route)
- คำหยาบ zh/ko/lo (ตรงส่วนของข้อความ) · กฎหมาย/ยินยอม = th/en เท่านั้น ภาษาอื่นแสดงอังกฤษ + แจ้ง
- ตรวจคำแปล: `docs/i18n-review.md` · E2E 384px 5 ภาษา (login → onboarding → home → เซิร์ฟเวอร์ → แชท → settings → สลับภาษา → privacy) ไม่ล้น

## Production arena.aaiixz.com (#esport-prod · Kelvin อนุมัติ 1 ธ.ค. 2569 21:04)
- Worker `aaiixz-arena` + D1 `aaiixz-arena` (สร้างเองตอน deploy ครั้งแรก) · custom domain arena.aaiixz.com (Cloudflare สร้าง record เฉพาะ arena) · Workers Free
- deploy: Actions → **Deploy production (arena.aaiixz.com)** → Branch = main → confirm = `arena.aaiixz.com` → cron = on (off ถ้า deploy ล้มเพราะ cron ครบ 5 ตัว) · รันจาก branch อื่นจะถูกข้าม
- ค่าใน wrangler.jsonc: SITE_URL, BETA_MODE=0 (#esport-open Kelvin 1 ธ.ค. 22:20: ทุกคนสมัครได้ทุกโซน · ตัวแปรที่อยู่ใน wrangler.jsonc ถูก deploy ทับค่าใน dashboard เสมอ → เปลี่ยนต้องแก้ที่ไฟล์), MEDIA_CAPABILITY_URLS=1, keep_vars (ตัวแปรใน dashboard ไม่ถูก deploy ทับ) · preview-login ปิดเสมอ (SITE_URL aaiixz.com)
- Worker secrets/vars ที่ Kelvin ใส่เอง (Worker aaiixz-arena → Settings → Variables and Secrets):
  - จำเป็น: `SUPER_ADMIN_EMAILS` (อีเมล Google ของ Kelvin) · `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (redirect `https://arena.aaiixz.com/api/auth/callback/google`)
  - ตามต้องการ: `RESEND_API_KEY` (ล็อกอินอีเมล/อีเมลผู้ปกครอง — ต้องยืนยันโดเมนที่ Resend = เพิ่ม DNS record → Kelvin ตัดสิน) · `TURN_KEY_ID` + `TURN_KEY_API_TOKEN` (โทร 1:1 ผู้เยาว์ต้องมี) · `REALTIME_APP_ID/SECRET` (ห้องเสียงกลุ่ม) · `CF_ANALYTICS_TOKEN` + `CF_ACCOUNT_ID` · `TWITCH_CLIENT_ID/SECRET` · `LUMIVARA_LINK_SECRET`
  - ห้ามตั้ง: `PREVIEW_LOGIN_SECRET`, `DEV_*`
- โค้ดเชิญชุดแรก: ล็อกอินด้วยอีเมลใน SUPER_ADMIN_EMAILS (super admin ข้ามโค้ดเบต้าได้) → onboarding โซนไทย → /admin → "โค้ดเชิญเบต้า" ใส่จำนวนครั้ง/วันหมดอายุ → สร้าง → ส่งโค้ดให้ผู้ทดสอบ

## สายที่มีผู้เยาว์ผ่าน relay (#esport-teen-relay · Kelvin เลือก ค 1 ธ.ค. 2569)
- ผู้เยาว์ = อายุ < 18 ทุกโซน + โซนไทย < 20 (ไม่รู้วันเกิด = ผู้เยาว์) · สาย 1:1 ที่มีผู้เยาว์ฝั่งใดฝั่งหนึ่ง → `/api/calls/ice` คืน TURN อย่างเดียว + forceRelay ทั้งสองฝั่ง
- DO บังคับเอง: ทิ้ง candidate host/srflx/prflx · SDP ตัด a=candidate ที่ไม่ใช่ relay + c=/a=rtcp เป็น 0.0.0.0 · ไม่มี TURN = invite/ICE ถูกปฏิเสธ `relay_unavailable`
- ถึงเพดานข้อมูลวัน: สายผู้เยาว์เหลือเสียง (invite video=false + m=video port 0) ไม่ตกกลับ P2P · relay นับเข้ามิเตอร์ turn เดิม
- E2E coturn: วัยรุ่น↔ผู้ใหญ่ = relay/relay ทั้งคู่ (remote candidate มีแต่ relay) · ผู้ใหญ่↔ผู้ใหญ่ = host ตรง · ไม่มี TURN = ข้อความแจ้ง โทรไม่ได้
- ร่าง /privacy `draft-2026-12-01-r2` (หัวข้อการโทร + ตัด UA)

## Preview (#esport-preview · 1 ธ.ค. 2569)
- URL: https://esport-hub-preview.wanchalerml7.workers.dev (Worker `esport-hub-preview`, D1 `esport-hub`, cron `17 * * * *` ลงได้ ไม่เกินโควตา cron) · R2 ปิด (รูปเก็บใน DO)
- deploy: push branch `claude/**` (ที่แก้โค้ด) หรือ Actions → Deploy preview → Run workflow · ผล smoke test อยู่ในสรุป workflow (sandbox ของ DEV เข้า workers.dev ไม่ได้)
- บัญชีทดสอบ: `/preview-login` (อีเมลอะไรก็ได้ + `PREVIEW_LOGIN_SECRET`) — เปิดเมื่อตั้ง Worker secret บน **esport-hub-preview เท่านั้น** (≥ 24 ตัว) · host aaiixz.com / SITE_URL aaiixz.com = ปิดเสมอ · บันทึก admin_audit
- preview ไม่ได้ตั้ง BETA_MODE (สมัครไม่ต้องใช้โค้ด) · แอดมิน = ตั้ง `SUPER_ADMIN_EMAILS` บน preview เป็นอีเมลทดสอบ แล้วเข้า /preview-login ด้วยอีเมลนั้น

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
3. **OAuth**: หลังได้ URL preview → Google redirect URI = `<URL>/api/auth/callback/google` · ใส่ secret ใน Worker: `GOOGLE_CLIENT_ID/SECRET`
4. **อีเมล**: สมัคร Resend ฟรี + ยืนยันโดเมน → secret `RESEND_API_KEY` + แก้ `EMAIL_FROM`
5. ทนายตรวจข้อความยินยอมร่าง (th/en) ก่อนเปิดเบต้า
6. ตั้ง default branch ของ repo เป็น `main` (เครื่อง DEV ตั้งไม่ได้)

## ขั้นต่อไป
- เฟส 1 ครบตามตารางด้านบน · รอกล่องเฟส 2
- เพิ่ม app_admins คนแรก (`wrangler d1 execute esport-hub --remote --command "INSERT INTO app_admins ..."`)
- **ความเร็ว (#esport-speed · Kelvin 2 ธ.ค. 20:56 "กดหน่วงทุกหน้า")**: สาเหตุหลัก = D1 production (`aaiixz-arena`) สร้างจาก GitHub runner ในสหรัฐฯ ไม่ระบุ location → primary อยู่อเมริกา · หน้าหนึ่งถาม D1 7–20 ครั้ง (DM 20) จาก colo ใกล้ผู้ใช้ไทย/ลาว = ข้ามมหาสมุทรทุกครั้ง + link ปิด prefetch แตะแล้วไม่มีอะไรขึ้นจนกว่า SSR เสร็จ · แก้: Smart Placement (`placement.mode=smart` ฟรี) · Server-Timing ทุกคำขอ (`src/server/timing.ts`: total/d1 ครั้ง+ms/cold) · อ่าน D1 ซ้ำในคำขอเดียว = ใช้ผลเดิม (ล้างเมื่อเขียน · ไม่ข้ามคำขอ/ผู้ใช้) · หน้าห้องยิง query พร้อมกัน · 5 แท็บหลัก prefetch โครงหน้า (`TabLink` + `loading.tsx` ทุกแท็บ + จุดกำลังโหลด `useLinkStatus`) · ห้องเสียง lazy load · วัด: `e2e/perf.e2e.ts` (local) + `.github/workflows/perf-probe.yml` (production/preview จริง) · ทางเลือกถัดไป (Kelvin เลือก): เปิด D1 read replication (ฟรี · ต้องแก้โค้ดใช้ Sessions API) หรือย้าย D1 ไป APAC (สร้างใหม่ + ย้ายข้อมูล)
- **ผู้ช่วย AI เก่งขึ้น (#kool-smarter · Kelvin 10 ธ.ค. 22:02 จากภาพจอ "Bà bà đi" / "ภาษาท้าย")**: `src/server/ai/brain.ts` prompt ใหม่ = ความรู้รอบด้าน ตอบยาวได้ ≤ ~8 ประโยคเมื่อเป็นคำถามความรู้ · small talk อบอุ่นไม่บรรยายว่าเป็น AI · เดาคำที่ถอดเสียง/พิมพ์ผิด · ไทยใช้ ผม/ครับ ตลอด · ไม่รู้/ไม่มั่นใจ = ค้นเว็บ (ไม่ใช่แค่ข่าว/อากาศ) ≤ 2 ครั้ง/คำถาม ไม่เกินโควตาที่เหลือ (`searchLeft`) · `MAX_OUTPUT_TOKENS` 700 · effort medium · เพดานเดิมไม่เปลี่ยน ($30 รวม · ค้น $10 · 5 ครั้ง/คน/วัน) · คุยเสียง: ส่ง `lang` ของแอป → `@cf/openai/whisper-large-v3-turbo` + `language` + vad (ล้ม = ตกไป whisper เดิม) · นับโควตา 47 neurons/นาที · ⚠️ ยังไม่ได้ทดสอบ turbo กับ Workers AI จริง (dev ใช้ AI_MOCK)
