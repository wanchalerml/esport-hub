/** Auth ทำเอง: ลิงก์อีเมล, session cookie HttpOnly, CSRF, OAuth (state + PKCE), ค่าตั้งอายุ/ผู้ปกครอง */
import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSession, loginWithIdentity, readSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import { completeOnboarding, getMyProfile } from "../src/server/services/profiles";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const cookiesOf = (res: Response) => res.headers.getSetCookie();

afterEach(() => vi.restoreAllMocks());

describe("ลิงก์อีเมล", () => {
  it("ขอลิงก์ → เปิดลิงก์ได้ session + ไป onboarding · ใช้ซ้ำไม่ได้", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, {
      method: "POST",
      headers: { Origin: ORIGIN },
      body: JSON.stringify({ email: "New@X.test", next: "/home" }),
    });
    expect(r.status).toBe(200);
    const { devLink } = (await r.json()) as { devLink: string };
    const v = await SELF.fetch(devLink, { redirect: "manual" });
    expect(v.status).toBe(302);
    expect(v.headers.get("Location")).toBe("/onboarding?next=%2Fhome");
    const cookies = cookiesOf(v);
    const sid = cookies.find((c) => c.startsWith("__Host-eh_sid="))!;
    expect(sid).toMatch(/HttpOnly/);
    expect(sid).toMatch(/Secure/);
    expect(sid).toMatch(/SameSite=Lax/);
    expect(cookies.find((c) => c.startsWith("__Host-eh_csrf="))).not.toMatch(/HttpOnly/);
    const again = await SELF.fetch(devLink, { redirect: "manual" });
    expect(again.headers.get("Location")).toBe("/login?error=link_invalid");
  });

  it("กันสแปม: ขอเกิน 5 ครั้ง/ชั่วโมง → 429 · อีเมลผิดรูปแบบ → 422", async () => {
    const post = (email: string) =>
      SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email }) });
    for (let i = 0; i < 5; i++) expect((await post("spam@x.test")).status).toBe(200);
    expect((await post("spam@x.test")).status).toBe(429);
    expect((await post("not-an-email")).status).toBe(422);
  });

  it("next ที่ชี้ออกนอกเว็บถูกแทนด้วย /home (กัน open redirect)", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, {
      method: "POST",
      headers: { Origin: ORIGIN },
      body: JSON.stringify({ email: "redir@x.test", next: "//evil.test" }),
    });
    const { devLink } = (await r.json()) as { devLink: string };
    expect((await SELF.fetch(devLink, { redirect: "manual" })).headers.get("Location")).toBe("/onboarding?next=%2Fhome");
  });
});

describe("session / CSRF", () => {
  it("mutation ไม่มี x-csrf-token → 403 · Origin อื่น → 403 · ถูกต้อง → 201", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    const post = (headers: Record<string, string>) =>
      SELF.fetch(`${ORIGIN}/api/servers`, { method: "POST", headers, body: JSON.stringify({ name: "CSRF test", country_zone: "th" }) });
    const cookie = `__Host-eh_sid=${s.token}`;
    expect(await (await post({ Cookie: cookie, Origin: ORIGIN })).json()).toEqual({ error: "csrf_token" });
    expect(await (await post({ Cookie: cookie, Origin: "https://evil.test", "x-csrf-token": s.csrf })).json()).toEqual({ error: "csrf_origin" });
    expect(await (await post({ Cookie: cookie, "x-csrf-token": s.csrf })).json()).toEqual({ error: "csrf_origin" });
    expect((await post({ Cookie: cookie, Origin: ORIGIN, "x-csrf-token": s.csrf })).status).toBe(201);
  });

  it("logout ลบ session · session หมดอายุใช้ไม่ได้ · token ปลอมใช้ไม่ได้", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    expect(await readSession(env.DB, s.token)).not.toBeNull();
    const out = await SELF.fetch(`${ORIGIN}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: `__Host-eh_sid=${s.token}`, Origin: ORIGIN, "x-csrf-token": s.csrf },
    });
    expect(out.status).toBe(200);
    expect(await readSession(env.DB, s.token)).toBeNull();
    const s2 = await createSession(ctxOf(u), u);
    expect(await readSession(env.DB, s2.token, Date.now() + 31 * 24 * 3600_000)).toBeNull();
    expect(await readSession(env.DB, "forged-token")).toBeNull();
  });

  it("D1 เก็บแค่ hash ของ session token", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    const row = await env.DB.prepare("SELECT count(*) AS n FROM sessions WHERE id_hash = ?").bind(s.token).first<{ n: number }>();
    expect(row?.n).toBe(0);
  });
});

describe("OAuth (Google / Discord)", () => {
  const oauthEnv = { ...env, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret", DISCORD_CLIENT_ID: "did", DISCORD_CLIENT_SECRET: "dsecret" };

  it("ยังไม่ตั้ง client → 503 oauth_not_configured", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/google/start`, { redirect: "manual" });
    expect(r.status).toBe(503);
  });

  it("Google: state + PKCE → แลก code → สร้างบัญชี · state ใช้ซ้ำ/ปลอมไม่ได้", async () => {
    const { startOAuth, finishOAuth } = await import("../src/server/auth/oauth");
    const ctx = makeCtx(oauthEnv, null);
    const url = new URL(await startOAuth(ctx, "google", ORIGIN, "/home"));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);
    const state = url.searchParams.get("state")!;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "at" });
      if (u.startsWith("https://openidconnect.googleapis.com/")) {
        return Response.json({ sub: "g-123", email: "gamer@gmail.test", email_verified: true, name: "Gamer", picture: "https://img/x.png" });
      }
      return new Response("unexpected", { status: 500 });
    });
    const r = await finishOAuth(ctx, "google", ORIGIN, "code-1", state);
    expect(r.next).toBe("/home");
    const tokenCall = fetchSpy.mock.calls.find((c) => String(c[0]).includes("oauth2.googleapis.com"))!;
    expect(String((tokenCall[1] as RequestInit).body)).toContain("code_verifier=");
    await expect(finishOAuth(ctx, "google", ORIGIN, "code-1", state)).rejects.toEqual(code("oauth_state_invalid"));
    await expect(finishOAuth(ctx, "google", ORIGIN, "code-1", "forged")).rejects.toEqual(code("oauth_state_invalid"));
    expect((await getMyProfile(makeCtx(oauthEnv, r.userId))).display_name).toBe("Gamer");
  });

  it("ผูกบัญชี: อีเมลยืนยันแล้วตรงกัน → บัญชีเดียวกัน · อีเมลไม่ยืนยัน → บัญชีใหม่", async () => {
    const ctx = ctxOf(null);
    const a = await loginWithIdentity(ctx, { provider: "email", email: "link@x.test", emailVerified: true });
    const b = await loginWithIdentity(ctx, { provider: "discord", providerAccountId: "d-1", email: "link@x.test", emailVerified: true });
    expect(b).toBe(a);
    const c = await loginWithIdentity(ctx, { provider: "discord", providerAccountId: "d-2", email: "link@x.test", emailVerified: false });
    expect(c).not.toBe(a);
    expect(await loginWithIdentity(ctx, { provider: "discord", providerAccountId: "d-1", email: null, emailVerified: false })).toBe(a);
  });

  it("callback ที่ state ผิด → กลับหน้า login พร้อม error", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/callback/discord?code=x&state=y`, { redirect: "manual" });
    expect(r.headers.get("Location")).toMatch(/^\/login\?error=/);
  });
});

describe("ค่าตั้งอายุ / ผู้ปกครอง", () => {
  it("MIN_AGE ปรับได้ (เช่น 16)", async () => {
    const u = await mkUser({ onboard: false });
    const ctx = makeCtx({ ...env, MIN_AGE: "16" }, u);
    await expect(completeOnboarding(ctx, { birth_date: birthForAge(15), country_zone: "th", username: "min16a" })).rejects.toEqual(code("under_minimum_age"));
  });

  it("flag ผู้ปกครอง (ปิดอยู่): ไทยอายุ 17 ใช้งานได้ปกติ", async () => {
    const u = await mkUser({ birth: birthForAge(17) });
    expect((await getMyProfile(ctxOf(u))).parental_consent).toBe("not_required");
    expect(await S.createServer(ctxOf(u), { name: "teen ok", country_zone: "th" })).toBeTruthy();
  });

  it("flag ผู้ปกครอง (เปิด): ไทยอายุ < 20 → required และใช้ฟีเจอร์สังคมไม่ได้ · ต่างประเทศไม่ติด", async () => {
    const on = { ...env, PARENTAL_CONSENT_TH_UNDER20: "1" };
    const th = await mkUser({ onboard: false });
    await completeOnboarding(makeCtx(on, th), { birth_date: birthForAge(19), country_zone: "th", username: "pc_th" });
    expect((await getMyProfile(makeCtx(on, th))).parental_consent).toBe("required");
    await expect(S.createServer(makeCtx(on, th), { name: "x1", country_zone: "th" })).rejects.toEqual(code("parental_consent_required"));
    const vn = await mkUser({ onboard: false });
    await completeOnboarding(makeCtx(on, vn), { birth_date: birthForAge(19), country_zone: "vn", username: "pc_vn" });
    expect((await getMyProfile(makeCtx(on, vn))).parental_consent).toBe("not_required");
  });
});
