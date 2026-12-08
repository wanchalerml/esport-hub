# แชทบน origin เดียวกับแอป (#arena-chat-same-origin · Kelvin 8 ธ.ค. 19:53)

ปัญหา: แอปที่ติดตั้ง (app.aaiixz.com) กดแชท → เปิด arena.aaiixz.com = คนละ origin → Android เปิดเป็นหน้าต่างซ้อน (X + "AaiixZ Arena arena.aaiixz.com")
ทางแก้: แชทเปิดที่ **https://app.aaiixz.com/chat/…** (origin เดียวกับแอป) · arena.aaiixz.com ยังใช้ได้ (ย้ายไปอยู่ใต้ /chat เช่นกัน)

## ทำอย่างไร
| เรื่อง | ทำที่ |
| --- | --- |
| Next `basePath: "/chat"` — Link/router/redirect เติมเอง · URL ที่เขียนเอง (fetch/WebSocket/`<a>`/`<img>`/push/สื่อ/อีเมล) ผ่าน `withBase()` หรือเขียน `/chat/...` ตรง | `next.config.ts` · `src/lib/base-path.ts` |
| ไฟล์ `public/` อยู่ใต้ `/chat/` (OpenNext วางไว้ที่ราก → ย้ายหลัง build) · `sw.js` มีที่รากด้วย (เครื่องที่ติดตั้ง SW เดิมอัปเดตได้) · `_headers` ให้ sw.js | `scripts/assets-base.mjs` (ใน `pnpm build:cf`) |
| Worker: `/chat/api/*` `/chat/m/*` → router ของ API (ตัด `/chat`) · `/chat/*` อื่น → Next · รากเดิมของ arena: หน้า = 308 → `/chat/...` · `/api/*` `/m/*` เดิมยังตอบ (OAuth callback ที่ลงทะเบียนไว้/ลิงก์เก่า) | `worker.ts` (test ใช้ `src/realtime/api-entry.ts` แบบเดียวกัน) |
| production route `app.aaiixz.com/chat*` → Worker นี้ (zone aaiixz.com เดิม · ไม่สร้าง/แก้ DNS record · ไม่มีค่าใช้จ่ายเพิ่ม) | `wrangler.jsonc` env.production |
| Origin/CSRF/CSP: `app.aaiixz.com` (= `SHELL_ORIGIN`) ถือเป็นเว็บเราเอง เพราะมาถึง Worker ได้ทาง route `/chat*` เท่านั้น | `src/server/security.ts` `allowedOrigin()` |
| เปิดบน origin ของ shell = โหมด Super Apps เสมอ · ไม่ลงทะเบียน SW ของแชท · ไม่ประกาศ manifest ของแชท (ใช้ของ shell) | `app-mode.ts` · `RegisterSW.tsx` · `layout.tsx` |
| SSO บน app.aaiixz.com: start ส่ง `return_to=https://app.aaiixz.com/chat/api/auth/sso/callback` (cookie state อยู่ origin นี้) · ปุ่ม Google บน origin นี้ → SSO (redirect_uri ของ Google ลงไว้ที่ arena เท่านั้น) | `router.ts` · `auth/sso.ts` |
| push ที่สมัครจาก origin ของ shell → ลิงก์ `https://app.aaiixz.com/chat/c/…` (เปิดในแอปเดียวกัน) | `services/push.ts` |
| arena.aaiixz.com: SW ลงทะเบียน `/chat/sw.js` ด้วย scope `/` = registration เดิม (ไม่เสียการสมัครแจ้งเตือน) · manifest `id` คง `/home` · `start_url` `/chat/home` | `RegisterSW.tsx` · `manifest.webmanifest` |

คุกกี้: คง `__Host-eh_sid` / `__Host-eh_csrf` (Path=/ ตามกฎ CLAUDE.md ห้ามใช้ Domain) — **ไม่ได้ทำ Path=/chat ตามที่แผนเสนอ** เพราะ `__Host-` บังคับ Path=/
ชื่อไม่ชนกับ shell · HttpOnly · ส่งไปกับคำขอของ shell บน app.aaiixz.com ด้วย (origin เดียวกันอ่าน/เรียก API แทนกันได้อยู่แล้วโดยธรรมชาติ) → ถ้าต้องการ Path=/chat ต้องเปลี่ยนเป็น `__Secure-` = แก้กฎใน CLAUDE.md (Kelvin ตัดสิน)

ภาษา (สัญญา nav.js §7): อ่าน `arena_lang` ของแอปก่อน `lang` ของแชท · บน app.aaiixz.com คุกกี้ `lang` = `Path=/chat` · เลือกภาษาในหน้าตั้งค่าของแชทบน origin นี้ตั้ง `arena_lang` ด้วย (ตัวเลือกเดียวทั้งแอป)
Service worker: บน origin ของแอปแชทไม่ลง SW ของตัวเอง (สัญญาอนุญาต "if the chat keeps one") · บน arena.aaiixz.com คงเดิม

## ต้องให้ shell ทำ (สัญญา)
1. `/_shell/sso`: รับ `return_to` เฉพาะ allowlist `https://arena.aaiixz.com/api/auth/sso/callback`, `https://app.aaiixz.com/chat/api/auth/sso/callback` แล้วส่ง code กลับที่นั่น (ไม่มี = ที่เดิม)
2. Service worker ของ shell (scope `/`) **ไม่ยุ่งกับ `/chat/*`** (ไม่ cache/ไม่ตอบ offline แทน · ปล่อยผ่านเครือข่าย) — แชทใช้ cache ของตัวเองไม่ได้บน origin นี้
3. ลิงก์แท็บแชทใน nav.js → `/chat/home` (origin เดียวกัน = ไม่เปิดหน้าต่างใหม่)
4. แจ้งเตือนแชทบนแอป: สมัครผ่าน `/chat/api/push/subscribe` (origin เดียวกัน) หรือทางเดิม PUSH_EXTRA_ORIGINS — ลิงก์ที่ได้เป็น app.aaiixz.com/chat/… แล้ว

## ขั้นเปิดใช้ (หลัง #merge-ok)
1. merge → deploy production (workflow เดิม) — token deploy ต้องมีสิทธิ์ **Workers Routes: Edit** บน zone aaiixz.com (ถ้าไม่มี deploy จะแจ้ง error ที่ขั้น route → Kelvin เพิ่มสิทธิ์ แล้วรันซ้ำ)
2. ตรวจ: `https://app.aaiixz.com/chat/home` ได้หน้าแชท · `https://app.aaiixz.com/` ยังเป็น shell · `https://arena.aaiixz.com/home` → `/chat/home`
3. shell เปลี่ยนลิงก์แชทเป็น `/chat/home` + ข้อ 1–2 ข้างบน

## เทียบทางเลือก
| ทาง | ข้อดี | ข้อเสีย |
| --- | --- | --- |
| **Worker route + basePath /chat (ทำแล้ว)** | origin เดียว ไม่มีหน้าต่างซ้อน · WebSocket/DO ตรง · ไม่มีค่าใช้จ่าย · Worker/DB/secrets ชุดเดียว | URL ของ arena.aaiixz.com เปลี่ยนเป็น /chat/… (ของเดิม 308 ให้) · ต้องพึ่ง shell 3 ข้อข้างบน |
| shell ฝัง iframe ของ arena.aaiixz.com | แชทไม่ต้องแก้เส้นทาง | กล้อง/ไมค์/แชร์จอต้อง allow · คีย์บอร์ด iOS ใน iframe · ปุ่มย้อนกลับ/ลิงก์ลึก/แจ้งเตือนต้องส่งข้ามกรอบ · ล็อกอินคนละ origin ยังอยู่ |
| Worker ตัวที่สอง (build basePath /chat) สำหรับ app.aaiixz.com | arena.aaiixz.com ไม่เปลี่ยน URL | build/deploy 2 ชุด · secrets ต้องใส่ซ้ำอีก Worker · ต้องแก้ URL ในโค้ดเท่ากันอยู่ดี |
