# โลโก้ + ธีม AaiixZ Arena (#arena-logo-v3-chat · #arena-theme-rrevx-chat)

- โลโก้ v3 (Kelvin 9 ธ.ค. 2569 22:51 "ใช้โลโก้ตัวใหม่") · ต้นฉบับ = repo **arena-superapp** PR #29 `claude/arena-logo-v3-dev` (e2ff3ea): `brand/` + `public/_shell/` — ทุกแชท/เอกสารใช้ไฟล์ชุดเดียวกัน **ห้ามวาดใหม่/ทำเวอร์ชันเอง**
- คัดลอกเข้า repo นี้ด้วย `python3 scripts/make-icons.py <โฟลเดอร์ arena-superapp>` (คัดลอก + ย่อขนาด/รวมเท่านั้น) · test `test/logo.test.ts` ตรวจ SHA-256 ของ SVG ให้ตรงต้นฉบับ
- ไฟล์ที่ได้: `public/icons/arena-icon.svg` (โลโก้ทุกจุดในแอป) · `arena-mark.svg` · icon-192/512 · maskable (พื้นเต็ม #0A1020 · โลโก้ใน safe zone 80%) · favicon · apple-touch · `badge-96.png` (badge แจ้งเตือน) · `logo-email.png` · `og.png` (รูปตอนแชร์ลิงก์)
- สีธีม = `public/_shell/app.css` ของ shell: พื้น #F5F6F1 · การ์ด #FFFFFF · เส้น #DEE2D9 · ตัวอักษร #14213D/#2F3A52/#4F586C · หัว/แถบ #0A1020 · ปุ่มหลัก gradient #22D3EE→#7DF0C0(55%)→#A3E635 ตัวอักษร #0A1020
  - ลิงก์ใช้ #0C7489 (ของ shell #0E7C94 ได้ 4.47:1 บนพื้น #F5F6F1 ไม่ถึง AA → เข้มขึ้นเล็กน้อย) · โหมดมืด: พื้น #0A1020 การ์ด #0F1A2F ลิงก์ #5FD6E8
  - ไม่ใช้ gradient เป็นสีตัวอักษร · E2E `e2e/theme-rrevx.e2e.ts` ตรวจ contrast ทุกตัวอักษร ≥ 4.5:1
- ทุกลิงก์ไอคอนต่อ `?v=ICON_V` (`src/lib/icon-version.ts` + `public/sw.js` = hash ของไฟล์ไอคอน เขียนโดยสคริปต์) → เปลี่ยนโลโก้ = URL ใหม่ ไม่ค้างแคช
- `README-superapp.md` = README brand/ ต้นฉบับ (สำเนา) · `arena-logo-v3-1024.png` (โปร่ง) · `arena-logo-v3-navy-1024.png` (ไอคอนมุมมน)
