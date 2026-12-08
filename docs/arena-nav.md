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

ทดสอบ: `e2e/arena-nav.e2e.ts` (11 ขนาดจอ × Chromium/WebKit + standalone · ภาพที่ `docs/review/arena-nav/`) · `test/arena-nav.test.ts`
