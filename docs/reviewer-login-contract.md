# สัญญา: เซสชัน shell ของผู้ตรวจ Google Play (#reviewer-login · ร่างให้ Arena DEV)

## ปัญหา
สัญญา SSO เดิม (`docs/sso-contract.md`) ไหลทางเดียว: **shell ล็อกอิน Google → ออก code → แชท** · ผู้ตรวจไม่มี Google → shell ไม่มีเซสชัน
ฝั่งแชททำล็อกอินผู้ตรวจแล้ว (`/chat/login/review` · อีเมล + รหัสผ่าน · allowlist · rate limit · ปิดเป็นค่าเริ่ม) → ต้องให้ shell ออกเซสชันจากผลนั้น

## ข้อเสนอ (ทางกลับ · ใช้ key เดิม ไม่เพิ่ม secret)
หลังล็อกอินผู้ตรวจสำเร็จ แชท 302 ไป `${SHELL_ORIGIN}/_shell/sso/reviewer?code=<code>&next=/chat/home`
- `code = "v1r." + b64url(payload) + "." + b64url(HMAC-SHA256(SSO_SHARED_KEY, "arena-sso-reviewer.v1." + b64url(payload)))`
  - คำนำหน้า `arena-sso-reviewer.v1.` ต่างจาก code ขาไป (`arena-sso.v1.`) → เอา code ขาไปมาใช้ขากลับไม่ได้ (และกลับกัน)
- `payload` (JSON):
  | ช่อง | ค่า |
  | --- | --- |
  | `iss` | `https://arena.aaiixz.com` (แชท) |
  | `aud` | origin ของ shell (`https://app.aaiixz.com`) |
  | `sub` | `reviewer:<user id ของแชท>` |
  | `email` | อีเมลผู้ตรวจ (อยู่ใน `REVIEWER_EMAILS`) |
  | `kind` | `"reviewer"` |
  | `iat` / `exp` | วินาที · `exp - iat ≤ 60` |
  | `jti` | สุ่ม 16 ไบต์ b64url |
- shell ตรวจ: ลายเซ็น (key ปัจจุบัน + ก่อนหน้า) · `aud` = ตัวเอง · `iss` = แชท · หมดอายุ (เผื่อ 5 วิ) · `kind` = reviewer · `jti` ใช้ครั้งเดียว (เก็บ ≥ 2 นาที)
- ผ่าน → สร้างเซสชัน shell ของบัญชีผู้ตรวจ (สิทธิ์ผู้ใช้ทั่วไป · ไม่มีแอดมิน/เงิน) → 302 `next` (รับเฉพาะ path ที่ขึ้นต้น `/` ไม่ใช่ `//`)
- ไม่ผ่าน → 302 `/chat/home` (เซสชันแชทยังใช้ได้)
- shell มีสวิตช์ของตัวเอง (`REVIEWER_LOGIN=on`) ปิด = endpoint 404 · ปิดพร้อมฝั่งแชทหลังแอปผ่าน

## ฝั่งแชท
- ทำแล้วใน PR นี้: ล็อกอินผู้ตรวจ + เซสชันแชท
- ยังไม่ทำ: ออก `v1r` code + redirect ไป shell — ทำเมื่อ Arena DEV ยืนยันสัญญานี้ (PR เล็กต่อ · ตรวจด้วยเทสต์ลายเซ็นเดียวกันทั้งสองฝั่ง)
