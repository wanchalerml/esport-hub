/** #arena-sso-contract-align: ล็อกอินเดียวผ่าน shell ตามสัญญา arena-superapp docs/sso-contract.md
 * test vector §5 · HMAC/หมุน key · state/cookie · ใช้ครั้งเดียว · aud/iss/exp/email_verified · error=unavailable · open redirect · ไม่มี key = 404 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signSsoCode, verifySsoCode } from "../src/server/auth/sso";
import { handleApi } from "../src/server/router";
import { mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const K_NEW = env.SSO_SHARED_KEY!;
const K_OLD = env.SSO_SHARED_KEY_PREV!;
const K_BAD = "some-other-key-not-a-secret-0123456789abcdef";

// test vector §5 ของสัญญา shell (key ทดสอบ ไม่ใช่ค่าจริง)
const TV = {
  key: "test-vector-key-not-a-secret-0123456789abcdef",
  state: "Zm9vYmFyYmF6cXV4cXV1eHh5enp5",
  iat: 1796601600,
  exp: 1796601660,
  code: "v1.eyJpc3MiOiJodHRwczovL2FwcC5hYWlpeHouY29tIiwiYXVkIjoiaHR0cHM6Ly9hcmVuYS5hYWlpeHouY29tIiwic3ViIjoiMTA5ODc2NTQzMjEwOTg3NjU0MzIxIiwiZW1haWwiOiJ0ZXN0ZXJAZXhhbXBsZS5jb20iLCJlbWFpbF92ZXJpZmllZCI6dHJ1ZSwibmFtZSI6IlRlc3QgVXNlciIsInN0YXRlIjoiWm05dlltRnlZbUY2Y1hWNGNYVjFlSGg1ZW5wNSIsImlhdCI6MTc5NjYwMTYwMCwiZXhwIjoxNzk2NjAxNjYwLCJqdGkiOiJBQUVDQXdRRkJnY0lDUW9MREEwT0R3In0.kIp4Tt3IARCGJb1ciCVMjc6h6jHHPUrblguQm-RlCkc",
};
const TV_ENV = { SSO_SHARED_KEY: TV.key, SHELL_ORIGIN: "https://app.aaiixz.com" };

async function start(next = "/home") {
  const r = await SELF.fetch(`${ORIGIN}/api/auth/sso/start?next=${encodeURIComponent(next)}`, { redirect: "manual" });
  expect(r.status).toBe(302);
  const loc = new URL(r.headers.get("Location")!);
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sso_state="))!;
  return { loc, state: loc.searchParams.get("state")!, cookie: cookie.split(";")[0] };
}
const payload = (state: string, over: Record<string, unknown> = {}) => {
  const iat = Math.floor(Date.now() / 1000);
  return {
    iss: "https://app.aaiixz.com",
    aud: "https://arena.aaiixz.com",
    sub: `${Math.floor(Math.random() * 1e15)}${Math.floor(Math.random() * 1e6)}`,
    email: `${crypto.randomUUID()}@sso.test`,
    email_verified: true,
    name: "Test",
    state,
    iat,
    exp: iat + 60,
    jti: crypto.randomUUID(),
    ...over,
  };
};
const callback = (q: string, cookie?: string) =>
  SELF.fetch(`${ORIGIN}/api/auth/sso/callback?${q}`, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });
const cb = (code: string, state: string, cookie?: string) => callback(`code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, cookie);
const loc = (r: Response) => r.headers.get("Location");
const sid = (r: Response) => r.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sid="));
const cleared = (r: Response) => r.headers.getSetCookie().some((c) => c.startsWith("__Host-eh_sso_state=;") && /Max-Age=0/.test(c));
/** state ใหม่ + code ที่เซ็นแล้ว (แต่ละครั้งที่ล้มเหลว state ถูกใช้ไปแล้วตามสัญญา) */
async function attempt(over: Record<string, unknown> = {}, key = K_NEW, next = "/home") {
  const s = await start(next);
  return cb(await signSsoCode(key, payload(s.state, over)), s.state, s.cookie);
}

describe("SSO test vector §5 (สัญญา shell)", () => {
  const nowIn = (TV.iat + 30) * 1000;
  it("code ของ shell ผ่าน เมื่อ now อยู่ระหว่าง iat–exp", async () => {
    const p = await verifySsoCode(TV_ENV, TV.code, TV.state, nowIn);
    expect(p).toMatchObject({ sub: "109876543210987654321", email: "tester@example.com", email_verified: true, jti: "AAECAwQFBgcICQoLDA0ODw" });
    expect(await signSsoCode(TV.key, JSON.parse(atob(TV.code.split(".")[1])))).toBe(TV.code); // ตัวเซ็นในเทสต์ = ของ shell
  });
  it("แก้ 1 ตัวอักษร (payload หรือ sig) = ไม่ผ่าน", async () => {
    const [v, p, s] = TV.code.split(".");
    const flip = (x: string, i: number) => x.slice(0, i) + (x[i] === "A" ? "B" : "A") + x.slice(i + 1);
    for (const bad of [`${v}.${flip(p, 40)}.${s}`, `${v}.${p}.${flip(s, 10)}`, `${v}.${p.slice(0, -1)}.${s}`]) {
      await expect(verifySsoCode(TV_ENV, bad, TV.state, nowIn)).rejects.toMatchObject({ code: "sso_invalid" });
    }
  });
  it("key อื่น / state อื่น / หลัง exp = ไม่ผ่าน", async () => {
    await expect(verifySsoCode({ ...TV_ENV, SSO_SHARED_KEY: K_BAD }, TV.code, TV.state, nowIn)).rejects.toMatchObject({ code: "sso_invalid" });
    await expect(verifySsoCode(TV_ENV, TV.code, "Zm9vYmFyYmF6cXV4cXV1eHh5enp6", nowIn)).rejects.toMatchObject({ code: "sso_invalid" });
    await expect(verifySsoCode(TV_ENV, TV.code, TV.state, (TV.exp + 6) * 1000)).rejects.toMatchObject({ code: "sso_expired" });
    await expect(verifySsoCode(TV_ENV, TV.code, TV.state, (TV.exp + 5) * 1000)).resolves.toBeTruthy(); // เผื่อนาฬิกา 5 วิ
  });
});

describe("SSO ผ่าน shell (เส้นทางจริง)", () => {
  it("start: state 43 ตัว + cookie __Host-eh_sso_state + 302 ไป shell", async () => {
    const s = await start();
    expect(s.loc.origin + s.loc.pathname).toBe("https://app.aaiixz.com/_shell/sso");
    expect(s.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.cookie).toBe(`__Host-eh_sso_state=${s.state}`);
    const row = await env.DB.prepare("SELECT provider FROM oauth_states WHERE provider = 'arena-sso' ORDER BY expires_at DESC LIMIT 1").first<{ provider: string }>();
    expect(row?.provider).toBe("arena-sso");
  });

  it("code ถูก → __Host-eh_sid + ล้าง cookie state · code เดิมส่งซ้ำ = ไม่ผ่าน (jti: แถว state ถูกลบแล้ว)", async () => {
    const s = await start("/friends");
    const code = await signSsoCode(K_NEW, payload(s.state));
    const r = await cb(code, s.state, s.cookie);
    expect(loc(r)).toBe("/chat/onboarding?next=%2Ffriends");
    expect(sid(r)).toMatch(/HttpOnly/);
    expect(cleared(r)).toBe(true);
    const again = await cb(code, s.state, s.cookie);
    expect(loc(again)).toBe("/chat/login?error=sso");
    expect(sid(again)).toBeUndefined();
  });

  it("#avatar-fix: picture จาก shell (lh3 เท่านั้น) → รูปโปรไฟล์ · บัญชีเดิมที่ไม่มีรูปได้รูปตอนล็อกอินครั้งถัดไป · มีแล้วไม่ทับ", async () => {
    const pic = (email: string) => env.DB.prepare("SELECT p.avatar_url FROM profiles p JOIN users u ON u.id = p.id WHERE u.email = ?").bind(email).first<string | null>("avatar_url");
    const sub = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
    const email = `${crypto.randomUUID()}@sso.test`;
    expect(loc(await attempt({ sub, email, picture: "https://evil.example/x.png" }))).toMatch(/^\/chat\/onboarding/);
    expect(await pic(email)).toBeNull(); // โดเมนอื่น = ไม่รับ
    expect(loc(await attempt({ sub, email }))).toMatch(/^\/chat\//);
    expect(await pic(email)).toBeNull(); // ไม่ส่ง picture = เหมือนเดิม (ไม่พัง)
    await attempt({ sub, email, picture: "https://lh3.googleusercontent.com/a/one" });
    expect(await pic(email)).toBe("https://lh3.googleusercontent.com/a/one");
    await attempt({ sub, email, picture: "https://lh3.googleusercontent.com/a/two" });
    expect(await pic(email)).toBe("https://lh3.googleusercontent.com/a/one"); // มีแล้วไม่ทับ
  });

  it("หมุน key: SSO_SHARED_KEY_PREV ใช้ได้ · key อื่น = ไม่ผ่าน", async () => {
    expect(loc(await attempt({}, K_OLD))).toMatch(/^\/chat\/onboarding/);
    expect(loc(await attempt({}, K_BAD))).toBe("/chat/login?error=sso");
  });

  it("ช่อง payload ผิดสัญญา = ไม่ผ่าน (aud/iss/email_verified/sub/exp-iat)", async () => {
    const now = Math.floor(Date.now() / 1000);
    for (const over of [
      { aud: "https://evil.test" },
      { iss: "https://evil.test" },
      { iss: "https://arena-superapp-preview.wanchalerml7.workers.dev" }, // preview ไม่อยู่ใน SHELL_ORIGINS
      { email_verified: false },
      { email_verified: "true" },
      { sub: "" },
      { sub: 123 },
      { iat: now - 10, exp: now + 120 }, // exp - iat > 60
    ]) {
      const r = await attempt(over);
      expect(loc(r), JSON.stringify(over)).toBe("/chat/login?error=sso");
      expect(sid(r)).toBeUndefined();
    }
  });

  it("หมดอายุ = sso_expired", async () => {
    const now = Math.floor(Date.now() / 1000);
    expect(loc(await attempt({ iat: now - 90, exp: now - 30 }))).toBe("/chat/login?error=sso_expired");
  });

  it("state ผิด: ไม่มี cookie / cookie ไม่ตรง / code เซ็นให้ state อื่น = ไม่ผ่าน (กัน login CSRF) · ล้าง cookie เสมอ", async () => {
    const a = await start();
    const b = await start();
    const codeA = await signSsoCode(K_NEW, payload(a.state));
    const r1 = await cb(codeA, a.state);
    expect(loc(r1)).toBe("/chat/login?error=sso");
    expect(cleared(r1)).toBe(true);
    expect(loc(await cb(codeA, a.state, b.cookie))).toBe("/chat/login?error=sso");
    expect(loc(await cb(codeA, b.state, b.cookie))).toBe("/chat/login?error=sso"); // b ถูกใช้ไปแล้วด้วย
    expect(loc(await cb(codeA, a.state, a.cookie))).toMatch(/^\/chat\/onboarding/); // a ยังไม่ถูกลบ (cookie ไม่ตรงในครั้งก่อน)
  });

  it("error=unavailable → หน้าล็อกอินปกติ + ลบ state + ล้าง cookie", async () => {
    const s = await start();
    const r = await callback(`error=unavailable&state=${s.state}`, s.cookie);
    expect(loc(r)).toBe("/chat/login");
    expect(cleared(r)).toBe(true);
    expect(loc(await cb(await signSsoCode(K_NEW, payload(s.state)), s.state, s.cookie))).toBe("/chat/login?error=sso"); // state ใช้ไปแล้ว
  });

  it("email_verified=true ผูกบัญชีเดิมตามอีเมล", async () => {
    const uid = await mkUser();
    const r = await attempt({ email: `${uid}@x.test` });
    expect(loc(r)).toBe("/chat/home");
    const linked = await env.DB.prepare("SELECT user_id FROM auth_accounts WHERE user_id = ? AND provider = 'google'").bind(uid).first();
    expect(linked).not.toBeNull();
  });

  it("open redirect: next ออกนอกเว็บ → /home", async () => {
    for (const next of ["//evil.test", "https://evil.test", "/\\evil.test"]) {
      const uid = await mkUser();
      expect(loc(await attempt({ email: `${uid}@x.test` }, K_NEW, next))).toBe("/chat/home");
    }
  });

  it("ไม่มี SSO_SHARED_KEY (หรือสั้น / มีแค่ PREV / SHELL_ORIGIN ไม่ใช่ https) = 404 ทั้งสองเส้น", async () => {
    for (const e of [
      { ...env, SSO_SHARED_KEY: undefined },
      { ...env, SSO_SHARED_KEY: "short" },
      { ...env, SHELL_ORIGIN: "http://app.aaiixz.com" },
    ]) {
      for (const path of ["/api/auth/sso/start", "/api/auth/sso/callback?code=x&state=y", "/api/auth/sso/callback?error=unavailable&state=y"]) {
        const r = await handleApi(new Request(`${ORIGIN}${path}`), e);
        expect(r?.status).toBe(404);
      }
    }
  });
});
