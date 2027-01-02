# สัญญา SSO: shell (app.aaiixz.com) ↔ AaiixZ Arena (arena.aaiixz.com)

**ฉบับหลัก = `docs/sso-contract.md` ของ repo arena-superapp** (shell เขียนและออก code จริงตามฉบับนั้น) — Arena ทำตามทุกข้อ (#arena-sso-contract-align)
โค้ดฝั่ง Arena: `src/server/auth/sso.ts` · test: `test/sso.test.ts` (รวม test vector §5 ของฉบับหลัก)

## สรุปฝั่ง Arena
- `GET /api/auth/sso/start?next=/path`
  - `state` สุ่ม 32 ไบต์ base64url (43 ตัว) → sha256 เก็บใน D1 `oauth_states` (provider `arena-sso`, 10 นาที, `next` ผ่าน `safeNext()`)
  - cookie `__Host-eh_sso_state=<state>; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
  - 302 `${SHELL_ORIGIN}/_shell/sso?state=<state>` · เริ่มที่ `chat.aaiixz.com` (#chat-domain) เติม `&return_to=https://chat.aaiixz.com/api/auth/sso/callback`
- `GET /api/auth/sso/callback?code=…&state=…` หรือ `?error=unavailable&state=…` — ตรวจตามลำดับ ข้อใดไม่ผ่าน = `/login?error=sso` (หมดอายุ = `sso_expired`)
  1. query `state` = cookie = แถวที่ยังไม่หมดอายุ → **ลบแถว + ล้าง cookie** (ทุกกรณีหลังจากนี้)
  2. `error=unavailable` → `/login` (หน้าล็อกอินปกติ) · ที่ `chat.aaiixz.com` → Google ตรง (`/api/auth/google/start?direct=1`)
  3. รูปแบบ `^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$` ยาว ≤ 2048
  4. `HMAC-SHA256(key = ไบต์ UTF-8 ของ secret ทั้งก้อน, "arena-sso.v1." + payload)` ลอง `[SSO_SHARED_KEY, SSO_SHARED_KEY_PREV]` เทียบด้วย `crypto.subtle.verify`
  5. `aud === "https://arena.aaiixz.com"` · `iss` ∈ `SHELL_ORIGINS` · `state` ตรงข้อ 1 · `exp ≥ now − 5 วิ` · `exp − iat ≤ 60` · `email_verified === true` · `sub` string ไม่ว่าง
  6. ใช้ครั้งเดียว: code ผูก `state` (ข้อ 5) และแถว state ถูกลบในข้อ 1 ก่อนตรวจ code เสมอ → ส่ง code เดิมซ้ำ = ไม่มีแถว = ปฏิเสธ · จึงไม่ต้องมีตาราง `jti` แยก (ไม่มี migration)
  7. `loginWithIdentity({provider:'google', providerAccountId: sub, email, emailVerified: true})` → `__Host-eh_sid` → 302 `next`

## ค่าตั้ง
| ชื่อ | ชนิด | ค่า |
| --- | --- | --- |
| `SSO_SHARED_KEY` | Worker secret | ค่าเดียวกับ shell (≥ 32 ไบต์) · Kelvin ตั้งเอง ห้ามอยู่ใน repo/แชท · **ไม่ตั้ง = `/api/auth/sso/*` ตอบ 404** |
| `SSO_SHARED_KEY_PREV` | Worker secret (ไม่บังคับ) | key ช่วงหมุน (ขั้นตามฉบับหลัก §6) |
| `SHELL_ORIGIN` | var | origin ที่ start ส่งไป · ค่าเริ่ม `https://app.aaiixz.com` |
| `SHELL_ORIGINS` | var (ไม่บังคับ) | `iss` ที่ยอมรับ คั่นด้วย comma · ไม่ตั้ง = `SHELL_ORIGIN` · ใส่ origin preview เฉพาะเมื่อตั้งใจ |
