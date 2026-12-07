/** #arena-sso-routes: ล็อกอินเดียวผ่าน shell (docs/sso-contract.md) — HMAC · state/cookie · ใช้ครั้งเดียว · หมดอายุ · email_verified · open redirect · ไม่มี key = 404 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signSsoCode, ssoKeys, type SsoClaims } from "../src/server/auth/sso";
import { handleApi } from "../src/server/router";
import { mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const [K_NEW, K_OLD] = ssoKeys(env);
const BAD = { kid: "t2", raw: new Uint8Array(32).fill(7) };

async function start(next = "/home") {
  const r = await SELF.fetch(`${ORIGIN}/api/auth/sso/start?next=${encodeURIComponent(next)}`, { redirect: "manual" });
  expect(r.status).toBe(302);
  const loc = new URL(r.headers.get("Location")!);
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sso="))!;
  return { loc, state: loc.searchParams.get("state")!, cookie: cookie.split(";")[0] };
}
const claims = (state: string, over: Partial<SsoClaims> = {}): SsoClaims => ({
  sub: `g${crypto.randomUUID().replace(/-/g, "")}`,
  email: `${crypto.randomUUID()}@sso.test`,
  ev: true,
  state,
  exp: Math.floor(Date.now() / 1000) + 60,
  jti: crypto.randomUUID(),
  ...over,
});
const callback = (code: string, state: string, cookie?: string) =>
  SELF.fetch(`${ORIGIN}/api/auth/sso/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, {
    redirect: "manual",
    headers: cookie ? { Cookie: cookie } : {},
  });
const sid = (r: Response) => r.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sid="));

describe("SSO ผ่าน shell", () => {
  it("start: เก็บ state + cookie __Host- แล้ว 302 ไป shell", async () => {
    const s = await start();
    expect(s.loc.origin + s.loc.pathname).toBe("https://app.aaiixz.com/_shell/sso");
    expect(s.state).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(s.cookie).toBe(`__Host-eh_sso=${s.state}`);
    const row = await env.DB.prepare("SELECT provider FROM oauth_states WHERE provider = 'arena-sso' ORDER BY expires_at DESC LIMIT 1").first<{ provider: string }>();
    expect(row?.provider).toBe("arena-sso");
  });

  it("code ถูก → ได้ __Host-eh_sid + ไป onboarding · ล้าง cookie state · ใช้ซ้ำไม่ได้", async () => {
    const s = await start("/friends");
    const code = await signSsoCode(K_NEW, claims(s.state));
    const r = await callback(code, s.state, s.cookie);
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe("/onboarding?next=%2Ffriends");
    expect(sid(r)).toMatch(/HttpOnly/);
    expect(r.headers.getSetCookie().some((c) => c.startsWith("__Host-eh_sso=;") && /Max-Age=0/.test(c))).toBe(true);
    const again = await callback(code, s.state, s.cookie);
    expect(again.headers.get("Location")).toBe("/login?error=sso");
    expect(sid(again)).toBeUndefined();
  });

  it("หมุน key: key เก่า (kid t1) ยังใช้ได้ · kid ที่ไม่รู้จัก = ไม่ผ่าน", async () => {
    const s = await start();
    expect((await callback(await signSsoCode(K_OLD, claims(s.state)), s.state, s.cookie)).headers.get("Location")).toMatch(/^\/onboarding/);
    const s2 = await start();
    const r = await callback(await signSsoCode({ kid: "zz", raw: K_NEW.raw }, claims(s2.state)), s2.state, s2.cookie);
    expect(r.headers.get("Location")).toBe("/login?error=sso");
  });

  it("HMAC ผิด / payload ถูกแก้ = ไม่ผ่าน", async () => {
    const s = await start();
    expect((await callback(await signSsoCode(BAD, claims(s.state)), s.state, s.cookie)).headers.get("Location")).toBe("/login?error=sso");
    const good = await signSsoCode(K_NEW, claims(s.state));
    const [v, kid, , sig] = good.split(".");
    const forged = btoa(JSON.stringify(claims(s.state, { email: "admin@x.test" }))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    expect((await callback(`${v}.${kid}.${forged}.${sig}`, s.state, s.cookie)).headers.get("Location")).toBe("/login?error=sso");
    // state ยังไม่ถูกใช้ → code ที่ถูกต้องยังเข้าได้
    expect((await callback(good, s.state, s.cookie)).headers.get("Location")).toMatch(/^\/onboarding/);
  });

  it("state ผิด: ไม่มี cookie / cookie ไม่ตรง / code เซ็นให้ state อื่น = ไม่ผ่าน (กัน login CSRF)", async () => {
    const a = await start();
    const b = await start();
    const codeA = await signSsoCode(K_NEW, claims(a.state));
    expect((await callback(codeA, a.state)).headers.get("Location")).toBe("/login?error=sso");
    expect((await callback(codeA, a.state, b.cookie)).headers.get("Location")).toBe("/login?error=sso");
    expect((await callback(codeA, b.state, b.cookie)).headers.get("Location")).toBe("/login?error=sso");
    expect((await callback(codeA, a.state, a.cookie)).headers.get("Location")).toMatch(/^\/onboarding/);
  });

  it("หมดอายุ (> 60 วิ) = sso_expired · exp ยาวเกินที่สัญญากำหนด = ไม่ผ่าน", async () => {
    const s = await start();
    const old = await signSsoCode(K_NEW, claims(s.state, { exp: Math.floor(Date.now() / 1000) - 30 }));
    expect((await callback(old, s.state, s.cookie)).headers.get("Location")).toBe("/login?error=sso_expired");
    const far = await signSsoCode(K_NEW, claims(s.state, { exp: Math.floor(Date.now() / 1000) + 3600 }));
    expect((await callback(far, s.state, s.cookie)).headers.get("Location")).toBe("/login?error=sso");
  });

  it("email_verified=false ไม่ผูกบัญชีเดิมตามอีเมล · true ผูกบัญชีเดิม", async () => {
    const uid = await mkUser();
    const email = `${uid}@x.test`;
    const s = await start();
    const r = await callback(await signSsoCode(K_NEW, claims(s.state, { email, ev: false })), s.state, s.cookie);
    expect(r.headers.get("Location")).toMatch(/^\/onboarding/); // บัญชีใหม่ (ไม่ได้เข้าบัญชีเดิมที่ onboard แล้ว)
    const users = await env.DB.prepare("SELECT count(*) AS n FROM users WHERE email = ?").bind(email).first<{ n: number }>();
    expect(users?.n).toBe(1);
    const s2 = await start("/home");
    const r2 = await callback(await signSsoCode(K_NEW, claims(s2.state, { email, ev: true })), s2.state, s2.cookie);
    expect(r2.headers.get("Location")).toBe("/home");
    const linked = await env.DB.prepare("SELECT user_id FROM auth_accounts WHERE user_id = ? AND provider = 'google'").bind(uid).first();
    expect(linked).not.toBeNull();
  });

  it("open redirect: next ออกนอกเว็บ → /home", async () => {
    for (const next of ["//evil.test", "https://evil.test", "/\\evil.test"]) {
      const s = await start(next);
      const uid = await mkUser();
      const r = await callback(await signSsoCode(K_NEW, claims(s.state, { email: `${uid}@x.test` })), s.state, s.cookie);
      expect(r.headers.get("Location")).toBe("/home");
    }
  });

  it("ไม่มี SSO_SHARED_KEY (หรือรูปแบบผิด / SHELL_ORIGIN ไม่ใช่ https) = 404 ทั้งสองเส้น", async () => {
    for (const e of [{ ...env, SSO_SHARED_KEY: undefined }, { ...env, SSO_SHARED_KEY: "short" }, { ...env, SHELL_ORIGIN: "http://app.aaiixz.com" }]) {
      for (const path of ["/api/auth/sso/start", "/api/auth/sso/callback?code=x&state=y"]) {
        const r = await handleApi(new Request(`${ORIGIN}${path}`), e);
        expect(r?.status).toBe(404);
      }
    }
  });
});
