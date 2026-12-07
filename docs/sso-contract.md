# สัญญา SSO: shell (app.aaiixz.com) ↔ AaiixZ Arena (arena.aaiixz.com)

#arena-sso-routes · ADR arena-superapp `docs/adr-sso.md` §2 ข (ทาง ข2) · โค้ดฝั่ง Arena: `src/server/auth/sso.ts` · test: `test/sso.test.ts`

## ลำดับ
1. ผู้ใช้กด "เข้าด้วยบัญชี Super Apps" → `GET https://arena.aaiixz.com/api/auth/sso/start?next=/path`
2. Arena สร้าง `state` (สุ่ม 32 ไบต์ base64url) → เก็บ sha256 ใน D1 `oauth_states` (provider `arena-sso`, อายุ 10 นาที) + cookie `__Host-eh_sso=<state>` (HttpOnly, Secure, SameSite=Lax) → 302 ไป `https://app.aaiixz.com/_shell/sso?state=<state>`
3. Shell ล็อกอิน Google (client `aaiixz-arena-prod`) แล้วออก `code` อายุ 60 วิ → 302 ไป **`https://arena.aaiixz.com/api/auth/sso/callback?code=<code>&state=<state>` เท่านั้น** (ห้ามรับปลายทางจาก query)
4. Arena ตรวจ (ข้อใดไม่ผ่าน = `/login?error=sso` หรือ `sso_expired`):
   - รูปแบบ + `kid` รู้จัก + HMAC ตรง (เทียบแบบเวลาคงที่)
   - `exp` ยังไม่เลย (เผื่อนาฬิกาคลาด 5 วิ) และไม่เกิน now + 65 วิ
   - `state` ใน query = cookie = `state` ใน payload
   - ลบแถว state ใน D1 (`DELETE … RETURNING`) → ใช้ครั้งเดียว (code ผูก state → ส่ง code ซ้ำ = ไม่มีแถว)
   - `loginWithIdentity({provider:'google', providerAccountId: sub, email, emailVerified: ev})` → `__Host-eh_sid` → ไป `next` (ผ่าน `safeNext()`: path ในเว็บเท่านั้น ไม่งั้น `/home`)

## รูปแบบ code
```
v1.<kid>.<payload>.<sig>
payload = base64url( UTF-8 JSON {"sub","email","ev","state","exp","jti"} )
sig     = base64url( HMAC-SHA256( key, "v1.<kid>.<payload>" ) )
```
- base64url = RFC 4648 §5 **ไม่มี `=`**
- ลายเซ็นคลุมสตริง ASCII `v1.<kid>.<payload>` ตามที่ส่งจริง (ไม่ต้อง canonicalize JSON — Arena ตรวจไบต์ที่ได้รับ)
- field (ลำดับใน JSON ตามนี้ แต่ Arena ไม่พึ่งลำดับ):
  | field | ชนิด | ความหมาย |
  | --- | --- | --- |
  | `sub` | string `[0-9A-Za-z_-]{1,255}` | Google `sub` (ผูกบัญชีด้วยค่านี้) |
  | `email` | string ≤ 254 หรือ `null` | อีเมลจาก Google |
  | `ev` | boolean | `email_verified` จาก Google · `false` = Arena **ไม่ผูกบัญชีเดิมตามอีเมล** |
  | `state` | string | ค่า `state` ที่ได้จาก query ของ `/_shell/sso` ตามตัว |
  | `exp` | integer (Unix วินาที) | = เวลาออก + 60 |
  | `jti` | string | สุ่ม ≥ 16 ไบต์ (ไว้ไล่ log) |
- ความยาว code รวม ≤ 2048

## Key + หมุน key
- Secret `SSO_SHARED_KEY` (Worker secret ทั้งสองฝั่ง · Kelvin สร้างสุ่ม 32 ไบต์ ตั้งเอง · ห้ามอยู่ในโค้ด/แชท)
- รูปแบบ: `<kid>:<base64url ของ key ≥ 32 ไบต์>` · `kid` = `[A-Za-z0-9_-]{1,16}` เช่น `k1`
- หมุน: ตั้ง Arena เป็น `"k2:<ใหม่>,k1:<เก่า>"` (รับได้สูงสุด 2 ตัว) → เปลี่ยน shell ไปเซ็นด้วย `k2` → รอ ≥ 2 นาที → ลบ `k1` ออกจาก Arena
- ไม่ตั้ง / ผิดรูป = `/api/auth/sso/*` ตอบ 404 (ส่วนอื่นไม่กระทบ)
- `SHELL_ORIGIN` (var · https เท่านั้น · ค่าเริ่ม `https://app.aaiixz.com`)

## ตัวอย่างฝั่ง shell (Workers / Web Crypto)
```ts
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function issueCode(kid: string, key: Uint8Array, p: { sub: string; email: string | null; ev: boolean; state: string }) {
  const body = { ...p, exp: Math.floor(Date.now() / 1000) + 60, jti: b64u(crypto.getRandomValues(new Uint8Array(16))) };
  const head = `v1.${kid}.${b64u(new TextEncoder().encode(JSON.stringify(body)))}`;
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${head}.${b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(head))))}`;
}
```
อ้างอิงที่ test ใช้จริง: `signSsoCode()` ใน `src/server/auth/sso.ts`
