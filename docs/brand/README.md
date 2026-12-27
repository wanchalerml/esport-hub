# โลโก้ + ธีม AaiixZ Chat (#chat-logo · #arena-theme-rrevx-chat)

- **โลโก้ "A นำทาง"** (#chat-logo issue #199 · Kelvin เลือกแบบ ค 27 ธ.ค. 2569 16:52) · ต้นฉบับ = repo **arena-superapp** PR #126 `claude/aaiixz-logo` (49a35a94): `brand/aaiixz/` + `public/_shell/` (= หน้าแบรนด์ AaiixZ) — **ห้ามวาดใหม่/ทำเวอร์ชันเอง**
- คัดลอกเข้า repo นี้ด้วย `python3 scripts/make-icons.py <โฟลเดอร์ arena-superapp>` (คัดลอก + ย่อขนาด/รวมเท่านั้น) · `test/logo.test.ts` ตรวจ SHA-256 ของ SVG ให้ตรงต้นฉบับ · `test/chat-logo.test.ts` ตรวจว่าไม่มีไฟล์ใน public/ ที่ยังเป็นไอคอนเดิม
- path เดิมทั้งหมด เปลี่ยนแค่เนื้อ: `public/icons/arena-icon.svg` (โลโก้ทุกจุดในแอป) · `arena-mark.svg` · icon-192/512 · maskable · favicon · apple-touch · `badge-96.png` (ทรง A ขาวล้วนโปร่งใส) · `logo-email.png` · `og.png` (= Social/aaiixz-og-1200x630)
- `aaiixz-mark*.svg` · `aaiixz-chat-{dark,light}.svg` = สำเนาจาก brand/aaiixz/Logos (ใช้อ้างอิง)
- สีธีม = `public/_shell/app.css` ของ shell: พื้น #F5F6F1 · การ์ด #FFFFFF · เส้น #DEE2D9 · ตัวอักษร #14213D/#2F3A52/#4F586C · หัว/แถบ #0A1020 · ปุ่มหลัก gradient #22D3EE→#7DF0C0(55%)→#A3E635 ตัวอักษร #0A1020
  - ลิงก์ใช้ #0C7489 (ของ shell #0E7C94 ได้ 4.47:1 บนพื้น #F5F6F1 ไม่ถึง AA → เข้มขึ้นเล็กน้อย) · โหมดมืด: พื้น #0A1020 การ์ด #0F1A2F ลิงก์ #5FD6E8
  - ไม่ใช้ gradient เป็นสีตัวอักษร · E2E `e2e/theme-rrevx.e2e.ts` ตรวจ contrast ทุกตัวอักษร ≥ 4.5:1
- ทุกลิงก์ไอคอนต่อ `?v=ICON_V` (`src/lib/icon-version.ts` + `public/sw.js` = hash ของไฟล์ไอคอน เขียนโดยสคริปต์) → เปลี่ยนโลโก้ = URL ใหม่ ไม่ค้างแคช
- `README-superapp.md` = README brand/ ต้นฉบับ (สำเนา) · ไฟล์โลโก้ v3 เดิมถูกลบแล้ว
