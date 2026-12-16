/**
 * ล็อกอินเดียวผ่าน shell Arena Super Apps (#arena-sso-routes · ADR §2 ข · Kelvin "#sso ข" ทาง ข2)
 * สัญญา = docs/sso-contract.md ของ repo arena-superapp (shell ออก code จริงแล้ว) — ไฟล์นี้ตามสัญญานั้นทุกข้อ (#arena-sso-contract-align)
 * โค้ดเปิด (AGPL) ไม่มีความลับ: key อยู่ใน Worker secret SSO_SHARED_KEY / SSO_SHARED_KEY_PREV เท่านั้น
 *
 * start:    state สุ่ม 32 ไบต์ → D1 oauth_states (provider='arena-sso', 10 นาที) + cookie __Host-eh_sso_state → 302 SHELL_ORIGIN/_shell/sso?state=
 * callback: ① state = cookie = แถวที่ยังไม่หมดอายุ → ลบแถว + ล้าง cookie ② error=unavailable → หน้าล็อกอินปกติ
 *           ③ code v1.<payload>.<sig> ④ HMAC-SHA256(UTF-8 ของ key, "arena-sso.v1."+payload) ลอง key ปัจจุบัน+ก่อนหน้า (crypto.subtle.verify)
 *           ⑤ aud/iss/state/exp/exp-iat≤60/email_verified/sub ⑥ ใช้ครั้งเดียว ⑦ loginWithIdentity(google, sub, email) เดิม
 * ⑥ jti: code ผูก state (ข้อ ⑤) และแถว state ถูกลบในข้อ ① ก่อนตรวจ code เสมอ → code เดิมส่งซ้ำ = ไม่มีแถว = ปฏิเสธ
 *   (state ใช้ได้ครั้งเดียว · code ใช้ได้กับ state เดียว) จึงไม่ต้องมีตาราง jti แยก/ไม่ต้อง migration
 */
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import type { Env } from "../env";
import { invalid } from "../errors";
import { b64url, safeEqual, sha256 } from "./crypto";
import { safeNext } from "./email";
import { loginWithIdentity } from "./session";

export const SSO_PROVIDER = "arena-sso";
export const SSO_COOKIE = "__Host-eh_sso_state";
/** aud ของ code = แชทนี้เสมอ (ค่าคงที่ในสัญญา) */
export const SSO_AUD = "https://arena.aaiixz.com";
/** เวลาที่ผู้ใช้มีให้ล็อกอินที่ shell (ถ้ายังไม่ได้ล็อกอิน) */
export const SSO_STATE_TTL_MS = 10 * 60_000;
/** อายุ code สูงสุด (exp - iat) · เผื่อนาฬิกาคลาด 5 วิ */
export const SSO_CODE_MAX_S = 60;
const SKEW_S = 5;
const CODE_RE = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const enc = new TextEncoder();

type SsoEnv = Pick<Env, "SSO_SHARED_KEY" | "SSO_SHARED_KEY_PREV" | "SHELL_ORIGIN" | "SHELL_ORIGINS">;

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** key = ไบต์ UTF-8 ของค่า secret ทั้งก้อน (ไม่ decode ไม่มี kid) · [ปัจจุบัน, ก่อนหน้า] · สั้นกว่า 32 ไบต์ = ไม่ใช้ */
export function ssoKeys(env: Pick<Env, "SSO_SHARED_KEY" | "SSO_SHARED_KEY_PREV">): Uint8Array<ArrayBuffer>[] {
  return [env.SSO_SHARED_KEY, env.SSO_SHARED_KEY_PREV]
    .map((v) => new Uint8Array(enc.encode(String(v ?? ""))))
    .filter((k) => k.length >= 32);
}

const httpsOrigin = (v: string): string | null => {
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};
/** origin ของ shell ที่ start ส่งผู้ใช้ไป · ค่าเริ่ม app.aaiixz.com */
export const shellOrigin = (env: Pick<Env, "SHELL_ORIGIN">) => httpsOrigin(env.SHELL_ORIGIN || "https://app.aaiixz.com");
/** iss ที่ยอมรับ: SHELL_ORIGINS (คั่นด้วย comma) · ไม่ตั้ง = SHELL_ORIGIN ตัวเดียว */
export function shellOrigins(env: Pick<Env, "SHELL_ORIGIN" | "SHELL_ORIGINS">): string[] {
  const list = env.SHELL_ORIGINS ? env.SHELL_ORIGINS.split(",") : [env.SHELL_ORIGIN || "https://app.aaiixz.com"];
  return list.map(httpsOrigin).filter((o): o is string => !!o);
}

/** เปิดใช้เมื่อมี SSO_SHARED_KEY (≥ 32 ไบต์) + origin ถูกต้อง · ไม่งั้นเส้นทางตอบ 404 (PREV อย่างเดียวไม่เปิด) */
export const ssoEnabled = (env: SsoEnv) =>
  ssoKeys({ SSO_SHARED_KEY: env.SSO_SHARED_KEY }).length > 0 && !!shellOrigin(env) && shellOrigins(env).length > 0;

const hmacKey = (raw: Uint8Array<ArrayBuffer>, use: "sign" | "verify") =>
  crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [use]);

export type SsoPayload = { iss: string; aud: string; sub: string; email: string; email_verified: true; name?: string; state: string; iat: number; exp: number; jti: string };

/** ฝั่ง shell (ใช้ในเทสต์ · ตามสัญญาข้อ 4 เดียวกับ src/sso.ts ของ shell) */
export async function signSsoCode(key: string, p: Record<string, unknown>): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(p)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(new Uint8Array(enc.encode(key)), "sign"), enc.encode(`arena-sso.v1.${payload}`));
  return `v1.${payload}.${b64url(new Uint8Array(sig))}`;
}

/** ข้อ ③–⑤: รูปแบบ + ลายเซ็น (เวลาคงที่) + ช่องตามสัญญา · ยังไม่แตะ D1 · ผิด = throw sso_invalid / sso_expired */
export async function verifySsoCode(env: SsoEnv, code: string, state: string, nowMs: number): Promise<SsoPayload> {
  const m = code.length <= 2048 ? CODE_RE.exec(code) : null;
  if (!m) throw invalid("sso_invalid");
  const [, payload, sig] = m;
  const msg = enc.encode(`arena-sso.v1.${payload}`);
  const sigBytes = b64urlDecode(sig); // 43 ตัว base64url = 32 ไบต์เสมอ (regex บังคับแล้ว)
  let ok = false;
  for (const k of ssoKeys(env)) if (await crypto.subtle.verify("HMAC", await hmacKey(k, "verify"), sigBytes, msg)) ok = true;
  if (!ok) throw invalid("sso_invalid");
  let p: Partial<SsoPayload>;
  try {
    p = JSON.parse(new TextDecoder().decode(b64urlDecode(payload))) as Partial<SsoPayload>;
  } catch {
    throw invalid("sso_invalid");
  }
  if (!p || typeof p !== "object") throw invalid("sso_invalid");
  if (p.aud !== SSO_AUD || typeof p.iss !== "string" || !shellOrigins(env).includes(p.iss)) throw invalid("sso_invalid");
  if (typeof p.state !== "string" || !safeEqual(p.state, state)) throw invalid("sso_invalid");
  if (p.email_verified !== true || typeof p.sub !== "string" || !p.sub || p.sub.length > 255) throw invalid("sso_invalid");
  // #reviewer-contract-v2: sub ของผู้ตรวจ (reviewer:*) เป็นของทางกลับเท่านั้น · ขาเข้าปฏิเสธ (กันสองชั้นกับ prefix ของ HMAC)
  if (p.sub.toLowerCase().startsWith("reviewer:")) throw invalid("sso_invalid");
  if (typeof p.email !== "string" || p.email.length > 254 || !p.email.includes("@")) throw invalid("sso_invalid");
  if (typeof p.iat !== "number" || typeof p.exp !== "number" || p.exp - p.iat > SSO_CODE_MAX_S) throw invalid("sso_invalid");
  if (p.exp < Math.floor(nowMs / 1000) - SKEW_S) throw invalid("sso_expired");
  return { ...(p as SsoPayload), email: p.email.trim().toLowerCase() };
}

/** start: คืน URL ของ shell + ค่า state สำหรับ cookie */
/** returnTo: URL callback เมื่อไม่ใช่ arena.aaiixz.com/api/auth/sso/callback (app.aaiixz.com/chat/... · #arena-chat-same-origin) → ส่งเป็น return_to ให้ shell ตรวจ allowlist */
export async function startSso(ctx: Ctx, next: string | null | undefined, returnTo: string | null = null): Promise<{ url: string; state: string }> {
  const origin = shellOrigin(ctx.env);
  if (!origin || !ssoEnabled(ctx.env)) throw invalid("sso_disabled");
  const state = b64url(crypto.getRandomValues(new Uint8Array(32))); // 43 ตัว
  // code_verifier ไม่ใช้กับ SSO (NOT NULL) → เก็บค่าว่าง · next ผ่าน safeNext() เดิม
  await run(
    ctx.db,
    "INSERT INTO oauth_states (state, provider, code_verifier, next_path, expires_at) VALUES (?, ?, '', ?, ?)",
    await sha256(state),
    SSO_PROVIDER,
    safeNext(next),
    ctx.now() + SSO_STATE_TTL_MS,
  );
  const u = new URL("/_shell/sso", origin);
  u.searchParams.set("state", state);
  if (returnTo) u.searchParams.set("return_to", returnTo);
  return { url: u.toString(), state };
}

/** ข้อ ①: query state = cookie = แถวที่ยังไม่หมดอายุ → ลบแถว (ใช้ครั้งเดียว) · คืน next */
export async function consumeSsoState(ctx: Ctx, stateParam: string | null, cookieState: string | null): Promise<string> {
  // login CSRF: state ต้องมาจากเบราว์เซอร์นี้ (cookie)
  if (!stateParam || !STATE_RE.test(stateParam) || !cookieState || !safeEqual(cookieState, stateParam)) throw invalid("sso_state_invalid");
  const st = await first<{ next_path: string }>(
    ctx.db,
    "DELETE FROM oauth_states WHERE state = ? AND provider = ? AND expires_at > ? RETURNING next_path",
    await sha256(stateParam),
    SSO_PROVIDER,
    ctx.now(),
  );
  if (!st) throw invalid("sso_state_invalid");
  return safeNext(st.next_path);
}

/** ข้อ ③–⑦ (หลัง consumeSsoState): ตรวจ code แล้วล็อกอินด้วยกฎผูกบัญชีเดิม · คืน userId */
export async function finishSso(ctx: Ctx, code: string, state: string, next?: string | null): Promise<string> {
  const p = await verifySsoCode(ctx.env, code, state, ctx.now());
  return loginWithIdentity(ctx, { provider: "google", providerAccountId: p.sub, email: p.email, emailVerified: true }, { via: "sso", next });
}

export const ssoStateCookie = (state: string) => `${SSO_COOKIE}=${state}; Path=/; Max-Age=${SSO_STATE_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
export const clearSsoCookie = () => `${SSO_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
