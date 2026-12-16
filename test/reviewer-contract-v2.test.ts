/** #reviewer-contract-v2: เวกเตอร์ SSO ร่วม · sub reviewer: ขาเข้า · เซสชัน 1 วัน · ปิด = เซสชันค้างใช้ไม่ได้ · แถบผู้ตรวจ · v1r */
import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import vectors from "../docs/sso-vectors.json";
import docs from "../docs/reviewer-login.md?raw";
import contract from "../docs/reviewer-login-contract.md?raw";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { REVIEWER_FLAG_COOKIE, REVIEWER_SESSION_TTL_MS } from "../src/server/auth/reviewer-emails";
import { REVIEWER_SETTING_KEY, disableReviewerLogin, hashPassword, readSessionChecked } from "../src/server/auth/reviewer-login";
import { clearSessionCache, readSession } from "../src/server/auth/session";
import { signSsoCode, verifySsoCode } from "../src/server/auth/sso";
import { issueReviewerCode, verifyReviewerCode } from "../src/server/auth/sso-reviewer";
import { clearSessionCookies } from "../src/server/http";
import { handleApi } from "../src/server/router";
import { mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const PW = "vector-test-password-24chars";
const EMAIL = "play-review@aaiixz.com";
let HASH = "";
const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

beforeAll(async () => {
  HASH = await hashPassword(PW, new Uint8Array(16).fill(5), 20_000);
});
beforeEach(async () => {
  await env.DB.prepare("INSERT INTO support_settings (key, value, updated_at) VALUES (?, ?, 0) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(REVIEWER_SETTING_KEY, HASH).run();
  clearSessionCache();
});

describe("#reviewer-contract-v2 เวกเตอร์ร่วม docs/sso-vectors.json", () => {
  const V_ENV = { SSO_SHARED_KEY: vectors.key, SHELL_ORIGIN: vectors.shell_origin };
  it("ลายเซ็นของทุกเวกเตอร์ = HMAC(key, sign_prefix + payload) ตามสูตร (ยกเว้นที่ตั้งใจแก้)", async () => {
    const key = await crypto.subtle.importKey("raw", enc.encode(vectors.key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    for (const v of vectors.vectors) {
      const [, p, sig] = v.code.split(".");
      expect(p, v.name).toBe(b64url(enc.encode(v.payload)));
      const want = b64url(await crypto.subtle.sign("HMAC", key, enc.encode(v.sign_prefix + p)));
      if ("tampered" in v) expect(sig, v.name).not.toBe(want);
      else expect(sig, v.name).toBe(want);
    }
  });

  it("chat-v1 (verifySsoCode): ตรงตาม expect ทุกข้อ · เหตุผลตรง", async () => {
    const list = vectors.vectors.filter((v) => v.verifier === "chat-v1");
    expect(list.length).toBeGreaterThanOrEqual(7);
    for (const v of list) {
      const run = verifySsoCode(V_ENV, v.code, (v as { state: string }).state, vectors.now_ms);
      if (v.expect === "accept") await expect(run, v.name).resolves.toMatchObject({ email: "user@example.com" });
      else await expect(run, v.name).rejects.toMatchObject({ code: (v as { reason: string }).reason });
    }
  });

  it("shell-v1r (verifyReviewerCode ตัวอ้างอิง): ตรงตาม expect ทุกข้อ", async () => {
    const list = vectors.vectors.filter((v) => v.verifier === "shell-v1r");
    expect(list.length).toBeGreaterThanOrEqual(8);
    for (const v of list) {
      const p = await verifyReviewerCode(V_ENV, v.code, { aud: vectors.shell_origin }, vectors.now_ms);
      if (v.expect === "accept") expect(p, v.name).toMatchObject({ kind: "reviewer", email: EMAIL });
      else expect(p, v.name).toBeNull();
    }
  });

  it("code ข้ามทางไม่ได้ทั้งสองทิศ: v1r ไม่ผ่านตัวตรวจ v1 · v1 ไม่ผ่านตัวตรวจ v1r", async () => {
    const r = vectors.vectors.find((v) => v.verifier === "shell-v1r" && v.expect === "accept")!;
    const i = vectors.vectors.find((v) => v.verifier === "chat-v1" && v.expect === "accept")!;
    await expect(verifySsoCode(V_ENV, r.code, "S".repeat(43), vectors.now_ms)).rejects.toMatchObject({ code: "sso_invalid" });
    expect(await verifyReviewerCode(V_ENV, i.code, { aud: vectors.shell_origin }, vectors.now_ms)).toBeNull();
  });

  it("sub reviewer: ขาเข้าถูกปฏิเสธแม้ลงชื่อถูก (ไม่ขึ้นกับ prefix ของ HMAC)", async () => {
    const payload = JSON.stringify({ iss: vectors.shell_origin, aud: vectors.chat_origin, sub: "Reviewer:abc", email: "a@example.com", email_verified: true, state: "S".repeat(43), iat: 1_797_399_990, exp: 1_797_400_040, jti: "x" });
    const code = await signSsoCode(vectors.key, JSON.parse(payload));
    await expect(verifySsoCode(V_ENV, code, "S".repeat(43), vectors.now_ms)).rejects.toMatchObject({ code: "sso_invalid" });
  });

  it("issueReviewerCode: ตัวตรวจอ้างอิงรับ · อายุ 60 วิ · sub reviewer:<id> · jti สุ่มไม่ซ้ำ", async () => {
    const now = 1_797_400_000_000;
    const a = await issueReviewerCode(V_ENV, vectors.shell_origin, "uid-1", EMAIL, now);
    const b = await issueReviewerCode(V_ENV, vectors.shell_origin, "uid-1", EMAIL, now);
    const p = await verifyReviewerCode(V_ENV, a, { aud: vectors.shell_origin }, now);
    expect(p).toMatchObject({ iss: vectors.chat_origin, aud: vectors.shell_origin, sub: "reviewer:uid-1", email: EMAIL, kind: "reviewer" });
    expect(p!.exp - p!.iat).toBe(60);
    expect((await verifyReviewerCode(V_ENV, b, { aud: vectors.shell_origin }, now))!.jti).not.toBe(p!.jti);
    expect(await verifyReviewerCode(V_ENV, a, { aud: vectors.shell_origin }, now + 120_000)).toBeNull();
  });
});

async function login(extra: Partial<Env> = {}, email = EMAIL) {
  const e = { ...(env as unknown as Env), ...extra };
  const res = (await handleApi(
    new Request(`${ORIGIN}/api/auth/reviewer-login`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }),
    e,
  ))!;
  const cookies = res.headers.getSetCookie();
  const token = /__Host-eh_sid=([^;]+)/.exec(cookies.find((c) => c.startsWith("__Host-eh_sid=")) ?? "")?.[1] ?? "";
  return { res, cookies, token, body: (res.status === 200 ? await res.json() : null) as { next: string } | null };
}

describe("#reviewer-contract-v2 เซสชันผู้ตรวจ 1 วัน + แถบผู้ตรวจ", () => {
  it("ล็อกอินผู้ตรวจ: เซสชัน 24 ชม. ไม่เลื่อนต่อ · cookie ธงแถบ · ไม่ออก code shell เมื่อ REVIEWER_SHELL_SSO ปิด", async () => {
    const t0 = Date.now();
    const { res, cookies, token, body } = await login();
    expect(res.status).toBe(200);
    expect(token).toBeTruthy();
    expect(cookies.some((c) => c.startsWith(`${REVIEWER_FLAG_COOKIE}=1`) && /Max-Age=86400/.test(c) && /Secure/.test(c))).toBe(true);
    expect(body!.next).toMatch(/\/home$/);
    expect(body!.next).not.toContain("_shell");
    const row = await env.DB.prepare("SELECT created_at, expires_at FROM sessions ORDER BY created_at DESC LIMIT 1").first<{ created_at: number; expires_at: number }>();
    expect(row!.expires_at - row!.created_at).toBe(REVIEWER_SESSION_TTL_MS);
    expect(row!.created_at).toBeGreaterThanOrEqual(t0 - 1000);
    // ใช้ได้ที่ +23 ชม. (ไม่เลื่อนอายุ) · หมดที่ +25 ชม.
    expect(await readSession(env.DB, token, row!.created_at + 23 * 3600_000)).not.toBeNull();
    expect((await env.DB.prepare("SELECT expires_at FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ?)").bind(EMAIL).first<{ expires_at: number }>())!.expires_at).toBe(row!.expires_at);
    clearSessionCache();
    expect(await readSession(env.DB, token, row!.created_at + 25 * 3600_000)).toBeNull();
  });

  it("REVIEWER_SHELL_SSO=on + SSO_SHARED_KEY: next = shell /_shell/sso/reviewer?code=v1r…&next=/chat/home · code ตรวจผ่านด้วย key เดียวกัน", async () => {
    const key = "x".repeat(40);
    const { body } = await login({ REVIEWER_SHELL_SSO: "on", SSO_SHARED_KEY: key, SHELL_ORIGIN: "https://app.aaiixz.com" });
    const u = new URL(body!.next);
    expect(`${u.origin}${u.pathname}`).toBe("https://app.aaiixz.com/_shell/sso/reviewer");
    expect(u.searchParams.get("next")).toMatch(/^\/.*home$/);
    const p = await verifyReviewerCode({ SSO_SHARED_KEY: key }, u.searchParams.get("code")!, { aud: "https://app.aaiixz.com" }, Date.now());
    expect(p).toMatchObject({ kind: "reviewer", email: EMAIL });
    // เปิดสวิตช์แต่ไม่มี key = ไม่ออก code (เซสชันแชทอย่างเดียว)
    const off = await login({ REVIEWER_SHELL_SSO: "on", SSO_SHARED_KEY: "" });
    expect(off.body!.next).not.toContain("_shell");
  });

  it("ปิดล็อกอิน (ปุ่มปิด/ลบรหัส) = เซสชันผู้ตรวจที่ค้างถูกลบทันที · เซสชันคนอื่นไม่โดน", async () => {
    const { token } = await login();
    expect(await readSession(env.DB, token)).not.toBeNull();
    const other = await mkUser();
    const otherTok = "other-session-token-aaaaaaaaaaaaaaaaaaaaaaaa";
    const hash = b64url(await crypto.subtle.digest("SHA-256", enc.encode(otherTok)));
    await env.DB.prepare("INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at, last_seen_at) VALUES (?, ?, 'c', ?, ?, ?)").bind(hash, other, Date.now(), Date.now() + 3600_000, Date.now()).run();
    const sup = await mkUser({ admin: true });
    await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(sup).run();
    await disableReviewerLogin(makeCtx(env as unknown as Env, sup, "198.51.100.77"));
    expect(await readSession(env.DB, token)).toBeNull();
    expect(await readSession(env.DB, otherTok)).not.toBeNull();
    // และล็อกอินใหม่ไม่ได้ (ไม่มีรหัส = 404)
    expect((await login()).res.status).toBe(404);
  });

  it("สวิตช์ฉุกเฉิน REVIEWER_LOGIN=off: เซสชันผู้ตรวจใช้ไม่ได้ทันที · ผู้ใช้ปกติไม่กระทบ", async () => {
    const { token } = await login();
    const e = env as unknown as Env;
    expect(await readSessionChecked(e, token)).not.toBeNull();
    expect(await readSessionChecked({ ...e, REVIEWER_LOGIN: "off" }, token)).toBeNull();
    const other = await mkUser();
    const tok = "normal-user-token-bbbbbbbbbbbbbbbbbbbbbbbbbb";
    const hash = b64url(await crypto.subtle.digest("SHA-256", enc.encode(tok)));
    await env.DB.prepare("INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at, last_seen_at) VALUES (?, ?, 'c', ?, ?, ?)").bind(hash, other, Date.now(), Date.now() + 3600_000, Date.now()).run();
    expect(await readSessionChecked({ ...e, REVIEWER_LOGIN: "off" }, tok)).not.toBeNull();
  });

  it("ออกจากระบบ ล้างธงแถบผู้ตรวจด้วย", () => {
    expect(clearSessionCookies().some((c) => c.startsWith(`${REVIEWER_FLAG_COOKIE}=;`) && /Max-Age=0/.test(c))).toBe(true);
  });
});

describe("#reviewer-contract-v2 docs", () => {
  it("สัญญา: ทางเข้าในแอป (ไม่ใช้ URL) · shell รู้สถานะจาก GET · เซสชัน 1 วัน · ปิด = ใช้ไม่ได้ · เวกเตอร์ร่วม", () => {
    for (const s of ["sso-vectors.json", "GET /chat/api/auth/reviewer-login", "Google Play reviewer sign-in", "24 ชม.", "REVIEWER_SHELL_SSO", "reviewer:"]) expect(contract).toContain(s);
    expect(docs).toContain("Me tab");
    expect(docs).not.toContain("Open https://app.aaiixz.com/chat/login/review");
  });
});
