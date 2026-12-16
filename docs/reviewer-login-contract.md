# สัญญา: เซสชัน shell ของผู้ตรวจ Google Play (#reviewer-login · #reviewer-contract-v2 · ให้ Arena DEV)

## ปัญหา
สัญญา SSO เดิม (`docs/sso-contract.md`) ไหลทางเดียว: **shell ล็อกอิน Google → ออก code → แชท** · ผู้ตรวจไม่มี Google → shell ไม่มีเซสชัน
ฝั่งแชททำล็อกอินผู้ตรวจแล้ว (`/chat/login/review` · อีเมล + รหัสผ่าน · allowlist · rate limit · ปิดเป็นค่าเริ่ม) → ต้องให้ shell ออกเซสชันจากผลนั้น

## ข้อเสนอ (ทางกลับ · ใช้ key เดิม ไม่เพิ่ม secret)
หลังล็อกอินผู้ตรวจสำเร็จ แชทตอบ `{next}` เป็น `${SHELL_ORIGIN}/_shell/sso/reviewer?code=<code>&next=/chat/home` (หน้าล็อกอินพาเบราว์เซอร์ไปเอง)
- `code = "v1r." + b64url(payload) + "." + b64url(HMAC-SHA256(SSO_SHARED_KEY, "arena-sso-reviewer.v1." + b64url(payload)))`
  - คำนำหน้า `arena-sso-reviewer.v1.` ต่างจาก code ขาเข้าแชท (`arena-sso.v1.`) → เอา code ข้ามทางไม่ได้ (ทั้งสองทิศ · มีเวกเตอร์ทดสอบ)
- `payload` (JSON):
  | ช่อง | ค่า |
  | --- | --- |
  | `iss` | `https://arena.aaiixz.com` (แชท) |
  | `aud` | origin ของ shell (`https://app.aaiixz.com`) |
  | `sub` | `reviewer:<user id ของแชท>` |
  | `email` | อีเมลผู้ตรวจ |
  | `kind` | `"reviewer"` |
  | `iat` / `exp` | วินาที · `exp - iat ≤ 60` |
  | `jti` | สุ่ม 16 ไบต์ b64url |
- shell ตรวจ: ลายเซ็น (key ปัจจุบัน + ก่อนหน้า) · `aud` = ตัวเอง · `iss` = แชท · หมดอายุ (เผื่อ 5 วิ) · `kind` = reviewer · `sub` ขึ้นต้น `reviewer:` · `jti` ใช้ครั้งเดียว (เก็บ ≥ 2 นาที)
- ผ่าน → สร้างเซสชัน shell ของบัญชีผู้ตรวจ (สิทธิ์ผู้ใช้ทั่วไป · ไม่มีแอดมิน/เงิน) → 302 `next` (รับเฉพาะ path ที่ขึ้นต้น `/` ไม่ใช่ `//`)
- ไม่ผ่าน → 302 `/chat/home` (เซสชันแชทยังใช้ได้)
- **ฝั่งแชทปฏิเสธ `sub` ที่ขึ้นต้น `reviewer:` ใน code ขาเข้า `v1`** (กันสองชั้น นอกจาก prefix ของ HMAC) · shell ควรปฏิเสธ `sub` ที่ขึ้นต้น `reviewer:` ใน Google SSO ของตัวเองเช่นกัน

## เวกเตอร์ทดสอบร่วม
`docs/sso-vectors.json` (key ทดสอบ + payload คงที่ → code ที่คาด + ผลที่ต้องได้ accept/reject) ครอบ `v1` (shell→แชท) และ `v1r` (แชท→shell) · Arena DEV คัดลอกไฟล์เดียวกันไปไว้ใน repo arena-superapp แล้วเขียนเทสต์ให้ตรวจ `shell-v1r` ผ่าน/ไม่ผ่านตามไฟล์ทุกข้อ · ฝั่งแชททดสอบ `chat-v1` และออก `v1r` เทียบไฟล์เดียวกัน (`test/reviewer-contract-v2.test.ts`) · ตัวอ้างอิง: `src/server/auth/sso-reviewer.ts`

## ทางเข้าในแอป Android (ไม่ใช้ URL)
แอปไม่มีช่อง URL → ผู้ตรวจเข้าทางปุ่มใน shell:
- shell แสดงลิงก์ **"Google Play reviewer sign-in"** บนแท็บ **/me** (ไม่แสดงตอนสวิตช์ปิด) ชี้ไป `/chat/login/review`
- shell รู้สถานะสวิตช์จาก **`GET /chat/api/auth/reviewer-login`** (ฝั่งเซิร์ฟเวอร์ของ shell · 200 `{"enabled":true}` = เปิด · 404 = ปิดหรือยังไม่ตั้งรหัส · `Cache-Control: no-store` · เก็บผลไว้ได้ไม่เกิน 60 วิ) หรือสวิตช์ของ shell เอง (`REVIEWER_LOGIN=on`) อย่างใดอย่างหนึ่งหรือทั้งคู่ (ต้องผ่านทั้งสองถ้ามีทั้งคู่)
- ข้อความ "วิธีการ" ใน Play ข้อ 1 = `Open the app > Me tab > tap Google Play reviewer sign-in` (อยู่ใน `docs/reviewer-login.md`)

## อายุเซสชัน + ปิดสวิตช์ (ทั้งสองฝั่ง)
- เซสชันแชทของผู้ตรวจอายุ **24 ชม. ไม่เลื่อนต่อ** · เซสชัน shell ของผู้ตรวจต้อง **≤ 24 ชม. ไม่เลื่อนต่อ** เช่นกัน
- แชท: ปุ่ม "ปิดล็อกอินผู้ตรวจ" (ลบรหัส) = **ลบเซสชันผู้ตรวจทั้งหมดทันที** · Worker var `REVIEWER_LOGIN=off` = เซสชันผู้ตรวจใช้ไม่ได้ทันที (แชทตรวจทุกคำขอเมื่อสวิตช์ off) · แชทอื่น ๆ ≤ 10 วิ (cache เซสชันต่อ isolate)
- shell: เซสชันที่ `kind=reviewer` ต้องตรวจซ้ำกับ `GET /chat/api/auth/reviewer-login` (cache ≤ 60 วิ) และสวิตช์ของ shell เอง · 404 หรือสวิตช์ปิด = เซสชันนั้นใช้ไม่ได้ทันที (ถือเป็นยังไม่ล็อกอิน)
- สุ่มรหัสใหม่ **ไม่** ตัดเซสชันที่ค้าง (ตั้งใจ) · อยากตัดให้กดปิดแล้วสุ่มใหม่

## ฝั่งแชท (#reviewer-contract-v2)
- ทำแล้ว: ออก `v1r` code (`issueReviewerCode`) + ตัวตรวจอ้างอิง (`verifyReviewerCode`) · เวกเตอร์ร่วม · ปฏิเสธ `reviewer:` ขาเข้า · เซสชัน 1 วัน · ปิด = ลบเซสชัน · แถบ "บัญชีผู้ตรวจ Google Play" ในแชท (cookie ธง `__Host-eh_rev` แสดงผลอย่างเดียว)
- **สวิตช์ส่ง code ให้ shell: Worker var `REVIEWER_SHELL_SSO=on`** (ไม่ตั้ง = ไม่ออก code ไม่ redirect = แชทอย่างเดียว · ตั้งหลัง shell ทำ `/_shell/sso/reviewer` แล้ว กันลิงก์ 404) · ต้องมี `SSO_SHARED_KEY` ด้วย
