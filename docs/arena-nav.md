# แถบล่าง Super Apps ในแชท (#arena-nav-chat · สัญญา #arena-nav v1)

ใช้เฉพาะโหมด Super Apps (`?app=superapp` · จำใน sessionStorage ของแท็บ · `?app=web` = ออก) — เว็บปกติไม่เปลี่ยน

| เรื่อง | ทำที่ |
| --- | --- |
| โหลด `<SHELL_ORIGIN>/_shell/nav.js` (แท็บ "chat" ไฮไลต์ · `html[data-arena-tab=chat]` + `data-tab` บน script) | `src/lib/app-mode.ts` (สคริปต์ใน `<head>`) |
| ของจริงโหลดไม่ได้ (404/ออฟไลน์/ไม่ตั้ง `has-arena-nav` ใน 0.8 วิ) → stub ตามสัญญา | `public/arena-nav-stub.js` |
| ใช้ nav.js จาก preview ของ shell ระหว่างรอของจริง | Worker var `SHELL_NAV_URL` (https เท่านั้น) |
| CSP `script-src` อนุญาตเฉพาะ origin ของ nav.js | `src/server/security.ts` + `src/lib/shell-nav.ts` |
| แถบล่างเดิม (แชท/เพื่อน/เซิร์ฟเวอร์/เกม/ตั้งค่า) ซ่อน · แชท · เพื่อน · ตั้งค่า = แท็บบน (`.wa-toptabs`) | `src/components/AppShell.tsx` + `globals.css` |
| โลโก้ A หัวทุกหน้า `[data-arena-logo]` → `https://app.aaiixz.com/` (nav.js ผูก) | AppShell + ห้องแชท |
| ห้องแชท/ห้องผู้ช่วย/สายเข้า → `html.arena-nav-hide` (`hideArenaNav()` นับซ้อนได้) | `src/lib/arena-nav-hide.ts` |
| เนื้อหา/ปุ่มลอยหลบ `--arena-nav-h` | `globals.css` |
| ยังไม่ล็อกอิน: `/` → `/home` · `/login` → `/api/auth/sso/start` (มี `?error=` = หน้าล็อกอินปกติ กันวน) · redirect ฝั่ง server พก `?app=superapp` ไปด้วย | `app-mode.ts` + `worker.ts` (`keepAppMode`) |

## หัวบน (#arena-top-chat · สัญญา nav.js v2 · Kelvin 8 ธ.ค. 19:53 "หน้าตาด้านบนให้เหมือนกันทุกหน้า")

| เรื่อง | ทำที่ |
| --- | --- |
| nav.js วาด `#arena-top` (โลโก้ A + Arena → หน้าหลัก · ตัวเลือกภาษา · ช่อง `[data-arena-top-action]` 1 ปุ่ม · 56px + safe-area) ตั้ง `html.has-arena-top` + `--arena-top-h` · ซ่อนเมื่อ `html.arena-nav-hide` | ของจริง: shell · ระหว่างรอ v2: `public/arena-nav-stub.js` วาดเฉพาะส่วนที่ของจริงยังไม่มี |
| ของจริงโหลดแล้วแต่ 0.8 วิ ยังไม่มี `has-arena-nav` **หรือ** `has-arena-top` → โหลด stub (เติมส่วนที่ขาด ไม่วาดซ้ำ) · ของจริง v2 ขึ้น = stub ไม่ถูกโหลด | `src/lib/app-mode.ts` |
| `html[data-arena-nav-aware]` = แชทเว้นที่หัว/แถบเอง (nav.js ไม่ต้องเติม padding ให้ body) | `app-mode.ts` + `globals.css` |
| หัวเดิม (ไอคอน + Chats + ภาษา) และหัว "AaiixZ Arena · In development" ซ่อน · ชื่อหน้า = แท็บย่อยใต้หัว (แชท · เพื่อน · ตั้งค่า · โครงระหว่างโหลดด้วย) · หน้าย่อยคงแถบ ย้อนกลับ+ชื่อ ใต้หัว | `AppShell.tsx` · `TopTabs.tsx` · `TabLoading.tsx` · `globals.css` |
| ห้องแชท/จอสาย/ห้องผู้ช่วย: `arena-nav-hide` → หัว shell ซ่อน ใช้หัวห้อง (ย้อนกลับ+ชื่อ+โทร) | เดิม (`hideArenaNav()`) |
| เลือกภาษาบนหัว → event `arena-lang` `{detail:{lang}}` → แชทเปลี่ยนเอง (cookie + โปรไฟล์) อยู่หน้าเดิม · ไม่มีคนรับ = `?lang=` แล้วโหลดใหม่ (สคริปต์ใน head ตั้ง cookie แล้วลบ `?lang=` ออกจาก URL) | `ArenaLangBridge.tsx` · `app-mode.ts` |

ทดสอบ: `e2e/arena-nav.e2e.ts` (11 ขนาดจอ × Chromium/WebKit + standalone · ภาพที่ `docs/review/arena-nav/`) · `test/arena-nav.test.ts`
