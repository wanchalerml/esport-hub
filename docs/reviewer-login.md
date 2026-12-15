# ล็อกอินผู้ตรวจ Google Play (#reviewer-login)

ผู้ตรวจ Google Play ล็อกอิน Arena ด้วยอีเมล + รหัสผ่าน (แทน Google) ที่ **`https://arena.aaiixz.com/chat/login/review`**
หน้านี้ไม่อยู่ในเมนูไหน · ปิดสวิตช์อยู่ = 404 · ค่าใช้จ่าย $0 · ไม่มี migration

## ความปลอดภัย
| ข้อ | ทำอย่างไร |
| --- | --- |
| ปิดเป็นค่าเริ่ม | เปิดเมื่อ Worker var `REVIEWER_LOGIN=on` **และ** มี `REVIEWER_EMAILS` **และ** secret `REVIEWER_PASSWORD_HASH` · ขาดข้อใด = 404 |
| allowlist | รับเฉพาะอีเมลใน `REVIEWER_EMAILS` (คั่นด้วย comma) · อีเมลใน `SUPER_ADMIN_EMAILS` ไม่รับ |
| รหัสผ่าน | เก็บแค่ hash PBKDF2-SHA256 100,000 รอบ · รหัสจริงไม่อยู่ใน repo / log / แชท |
| จำกัดความถี่ | ผิด ≥ 5 ครั้ง / 15 นาที / IP = 429 |
| ล็อก | ผิดรวม ≥ 10 ครั้ง / ชม. ต่ออีเมลผู้ตรวจ = ล็อก 1 ชม. (รหัสถูกก็ไม่รับ) |
| แจ้งเตือน | ผิดทุกครั้ง → #error-alert (`reviewer_login` · `bad_password` / `not_allowed` / `locked`): GitHub issue วันละครั้ง + push แอดมิน (ซ้ำไม่ถี่กว่าชั่วโมงละครั้ง) · IP เก็บเป็น hash |
| สิทธิ์บัญชี | ผู้ใหญ่ (วันเกิด 1990-01-01 · โซนไทย) · ลบออกจากแอดมินทุกครั้งที่ล็อกอิน · ไม่แตะเงิน/Premium |
| ของให้ลอง | เพื่อนทดสอบ `Arena Friend` (อีเมล `.invalid` ล็อกอินเองไม่ได้) + เซิร์ฟเวอร์ `Arena Review` ที่มีเพื่อนอยู่ด้วย · ใช้แชท/โทร/ตั้งค่าได้ครบ |

## Kelvin ตั้งค่า (ครั้งเดียว · ห้ามวางรหัสในแชท)
1. **สร้างรหัส + hash บนเครื่องตัวเอง** (ใน repo นี้ที่ clone ไว้ · ล็อกอิน wrangler แล้ว)
   ```bash
   node scripts/reviewer-password.mjs --put
   ```
   - สุ่มรหัส 20 ตัว → เขียนลงไฟล์ `reviewer-password.txt` (ไม่แสดงบนจอ · ไฟล์อยู่ใน .gitignore)
   - ส่ง hash เข้า Worker secret `REVIEWER_PASSWORD_HASH` (env production) ให้เลย
   - ไม่ใช้ wrangler: รันไม่ใส่ `--put` → ได้ hash บนจอ → Cloudflare › Workers & Pages › `aaiixz-arena` › Settings › Variables and Secrets › Add › Type **Secret** › Name `REVIEWER_PASSWORD_HASH` › วาง hash
   - อยากตั้งรหัสเอง: `node scripts/reviewer-password.mjs --ask --put` (พิมพ์แบบซ่อน ≥ 12 ตัว)
2. **ตั้ง Worker vars** (Cloudflare › Workers & Pages › `aaiixz-arena` › Settings › Variables and Secrets › Add · Type **Text**)
   - `REVIEWER_EMAILS` = อีเมลที่จะให้ผู้ตรวจ เช่น `play-review@aaiixz.com` (ไม่ต้องมีกล่องจดหมายจริง · ห้ามใช้อีเมลแอดมิน)
   - `REVIEWER_LOGIN` = `on`
   - Deploy › ค่า vars อยู่ต่อข้าม deploy (`keep_vars`)
3. **ลองเอง**: เปิด `https://arena.aaiixz.com/chat/login/review` → ใส่อีเมล + รหัสจาก `reviewer-password.txt` → ต้องเข้า /chat/home เห็นเพื่อน `Arena Friend` + เซิร์ฟเวอร์ `Arena Review`
4. **Play Console** › แอป › Policy › App content › **App access** › "All or some functionality is restricted" › Add instructions:
   - Name: `Reviewer sign-in`
   - Username: อีเมลในข้อ 2
   - Password: รหัสจาก `reviewer-password.txt`
   - Any other information (อังกฤษ): `Open https://arena.aaiixz.com/chat/login/review (not linked in the menu), sign in with the email and password above. A test friend "Arena Friend" and a sample server "Arena Review" are ready for chat and calls.`
   - เสร็จแล้ว **ลบไฟล์ `reviewer-password.txt`**
5. **หลังแอปผ่านรีวิว**: ตั้ง `REVIEWER_LOGIN` เป็น `off` (หรือลบ) → หน้า/endpoint เป็น 404 ทันที · จะใช้อีกครั้งค่อยเปิด (ถ้า Google ตรวจซ้ำ)

## เซสชัน shell (app.aaiixz.com)
ล็อกอินนี้ให้เซสชัน**แชท**ทันที (แชท/โทร/ตั้งค่าใช้ได้ครบใต้ /chat) · เซสชัน shell ต้องแก้ฝั่ง arena-superapp → สัญญา `docs/reviewer-login-contract.md` (แผนส่ง Arena DEV)
