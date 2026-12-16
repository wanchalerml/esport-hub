# ล็อกอินผู้ตรวจ Google Play (#reviewer-login)

ผู้ตรวจ Google Play ล็อกอิน Arena ด้วยอีเมล + รหัสผ่าน (แทน Google) ที่ **`https://arena.aaiixz.com/chat/login/review`**
หน้านี้ไม่อยู่ในเมนูไหน · ยังไม่สุ่มรหัส/ปิดอยู่ = 404 · ค่าใช้จ่าย $0 · ไม่มี migration

## ความปลอดภัย
| ข้อ | ทำอย่างไร |
| --- | --- |
| ปิดเป็นค่าเริ่ม | ยังไม่สุ่มรหัส = 404 · เปิดเมื่อ super admin กด "สุ่มรหัสใหม่" ที่ `/chat/admin/reviewer` · ปิด = ปุ่ม "ปิดล็อกอินผู้ตรวจ" (ลบ hash) · สวิตช์ฉุกเฉิน Worker var `REVIEWER_LOGIN=off` |
| อีเมลตายตัว | `play-review@aaiixz.com` + `play-review-2@aaiixz.com` (เครื่องที่ 2 ไว้โทรหากัน) · ไม่ต้องมีกล่องเมลจริง: ล็อกอินนี้ไม่ส่งเมลยืนยัน · ทับได้ด้วย var `REVIEWER_EMAILS` · อีเมลใน `SUPER_ADMIN_EMAILS` ไม่รับ |
| รหัสผ่าน | สุ่มบนเซิร์ฟเวอร์ 24 ตัว (~139 บิต · ไม่มีตัวสับสน 0/O/1/l/I) · แสดงครั้งเดียวในหน้าแอดมิน (response `no-store`) · เก็บแค่ hash PBKDF2-SHA256 100,000 รอบใน D1 `support_settings` (key `reviewer_login` · ไม่มี migration) · สุ่มใหม่ = รหัสเก่าใช้ไม่ได้ทันที · รหัสจริงไม่อยู่ใน repo / log / audit / แชท |
| ใครสุ่มได้ | super admin เท่านั้น (แอดมินธรรมดา = 403 · ลิงก์ไม่โชว์) · บันทึก admin_audit `reviewer_password_rotate` / `reviewer_login_off` (ไม่มีรหัส) |
| จำกัดความถี่ | ผิด ≥ 5 ครั้ง / 15 นาที / IP = 429 |
| ล็อก | ผิดรวม ≥ 10 ครั้ง / ชม. ต่ออีเมลผู้ตรวจ = ล็อก 1 ชม. (รหัสถูกก็ไม่รับ) |
| แจ้งเตือน | ผิดทุกครั้ง → #error-alert (`reviewer_login` · `bad_password` / `not_allowed` / `locked`): GitHub issue วันละครั้ง + push แอดมิน (ซ้ำไม่ถี่กว่าชั่วโมงละครั้ง) · IP เก็บเป็น hash |
| สิทธิ์บัญชี | ผู้ใหญ่ (วันเกิด 1990-01-01 · โซนไทย) · ลบออกจากแอดมินทุกครั้งที่ล็อกอิน · ไม่แตะเงิน/Premium |
| ของให้ลอง | เพื่อนทดสอบ `Arena Friend` (อีเมล `.invalid` ล็อกอินเองไม่ได้) + เซิร์ฟเวอร์ `Arena Review` · 2 บัญชีผู้ตรวจเป็นเพื่อนกันอัตโนมัติ (โทรหากันได้จริง) |

## Kelvin ตั้งค่า (หลัง deploy · ไม่ต้องวาง secret · ห้ามวางรหัสในแชท)
1. เปิด `https://arena.aaiixz.com/chat/admin/reviewer` (ล็อกอินด้วยอีเมล super admin) → กด **สุ่มรหัสใหม่ (เปิดใช้)**
2. กด **คัดลอก** → วางในช่อง Password ของ Play Console (แถว Chat) → ปิดหน้า (รหัสไม่แสดงซ้ำ · หายก็สุ่มใหม่แล้ววางใหม่)
3. ช่องอื่นของ Play (ชื่อ / Username `play-review@aaiixz.com` / วิธีการ) แผนกรอกให้ตามหัวข้อด้านล่าง
4. **หลังแอปผ่านรีวิว**: กด **ปิดล็อกอินผู้ตรวจ** → หน้า/endpoint เป็น 404 ทันที (Google ตรวจซ้ำ = สุ่มใหม่ + วางรหัสใหม่) · ฉุกเฉิน: Worker var `REVIEWER_LOGIN=off`

## Play Console › App content › **App access** › "All or some functionality is restricted" › Add instructions
- Name: `Chat`
- Username: `play-review@aaiixz.com`
- Password: (Kelvin วางจากปุ่มคัดลอก)
- Any other information: ข้อความด้านล่าง

## ข้อความสำหรับ Play (แถว Chat · ช่องวิธีการ)
```
Chat sign-in for reviewers (no Google account needed):
1. Open the app > Me tab > tap "Google Play reviewer sign-in".
2. Enter the username and password above and tap "Reviewer sign-in". You land on the Chat home screen.
3. Chat: open Friends > "Arena Friend" (test friend, already added) and send a message, photo or sticker. The server "Arena Review" has text channels for group chat.
4. Calls: a second reviewer account (play-review-2@aaiixz.com, same password) is already a friend. Sign it in on a second device, then from one device open the friend's chat and tap the voice or video call button; answer on the other device.
5. Settings: tap the profile picture / Settings to change name, language and notifications.
The reviewer accounts are adults with no admin or payment access. No purchases exist in the app.
```

## เซสชัน shell (app.aaiixz.com)
เซสชันผู้ตรวจอายุ 24 ชม. ไม่เลื่อนต่อ · ปุ่ม "ปิดล็อกอินผู้ตรวจ" = ลบเซสชันผู้ตรวจที่ค้างทันที · ในแชทมีแถบบาง "บัญชีผู้ตรวจ Google Play"
ล็อกอินนี้ให้เซสชัน**แชท**ทันที (แชท/โทร/ตั้งค่าใช้ได้ครบใต้ /chat) · เซสชัน shell ต้องแก้ฝั่ง arena-superapp → สัญญา `docs/reviewer-login-contract.md` (แผนส่ง Arena DEV)
