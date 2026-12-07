/**
 * ล็อกอินเดียวผ่าน shell Arena Super Apps (#arena-sso-routes · ADR §2 ข · Kelvin "#sso ข" ทาง ข2)
 * สัญญากับ shell: docs/sso-contract.md — โค้ดนี้เปิด (AGPL) ไม่มีความลับ: key อยู่ใน Worker secret SSO_SHARED_KEY เท่านั้น
 *
 * start:    สร้าง state → D1 oauth_states (provider='arena-sso') + cookie __Host-eh_sso → 302 ไป SHELL_ORIGIN/_shell/sso?state=
 * callback: ตรวจ HMAC (kid เลือก key · รองรับ 2 key ช่วงหมุน) → exp ≤ 60 วิ → state ตรง cookie → ลบแถว state (ใช้ครั้งเดียว)
 *           → loginWithIdentity({provider:'google', sub, email, emailVerified}) เดิม
 */
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import type { Env } from "../env";
import { invalid } from "../errors";
import { b64url, randomToken, safeEqual, sha256 } from "./crypto";
import { safeNext } from "./email";
import { loginWithIdentity } from "./session";

export const SSO_PROVIDER = "arena-sso";
export const SSO_COOKIE = "__Host-eh_sso";
/** เวลาที่ผู้ใช้มีให้ล็อกอินที่ shell (ถ้ายังไม่ได้ล็อกอิน) */
export const SSO_STATE_TTL_MS = 10 * 60_000;
/** อายุ code สูงสุดที่ยอม (shell ออก 60 วิ · เผื่อนาฬิกาคลาด 5 วิ) */
export const SSO_CODE_MAX_S = 60;
const SKEW_S = 5;

type Key = { kid: string; raw: Uint8Array<ArrayBuffer> };

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** SSO_SHARED_KEY = "kid:base64url(32 ไบต์)" หรือ 2 ค่า คั่นด้วย comma ("ใหม่,เก่า") · ผิดรูป = ไม่มี key */
export function ssoKeys(env: Pick<Env, "SSO_SHARED_KEY">): Key[] {
  const out: Key[] = [];
  for (const part of String(env.SSO_SHARED_KEY ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 2)) {
    const m = /^([A-Za-z0-9_-]{1,16}):([A-Za-z0-9_-]{43,})$/.exec(part);
    if (!m) continue;
    let raw: Uint8Array<ArrayBuffer>;
    try {
      raw = b64urlDecode(m[2]);
    } catch {
      continue;
    }
    if (raw.length >= 32) out.push({ kid: m[1], raw });
  }
  return out;
}

/** origin ของ shell (https เท่านั้น) · ค่าเริ่ม app.aaiixz.com */
export function shellOrigin(env: Pick<Env, "SHELL_ORIGIN">): string | null {
  try {
    const u = new URL(env.SHELL_ORIGIN || "https://app.aaiixz.com");
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** เปิดใช้เมื่อมี key + origin ถูกต้อง · ไม่งั้นเส้นทางตอบ 404 */
export const ssoEnabled = (env: Pick<Env, "SSO_SHARED_KEY" | "SHELL_ORIGIN">) => ssoKeys(env).length > 0 && !!shellOrigin(env);

async function hmac(raw: Uint8Array<ArrayBuffer>, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}

export type SsoClaims = { sub: string; email: string | null; ev: boolean; state: string; exp: number; jti: string };

/** ฝั่ง shell (ใช้ในเทสต์ + เป็นตัวอย่างอ้างอิงของสัญญา) */
export async function signSsoCode(key: Key, c: SsoClaims): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ sub: c.sub, email: c.email, ev: c.ev, state: c.state, exp: c.exp, jti: c.jti })));
  const head = `v1.${key.kid}.${payload}`;
  return `${head}.${b64url(await hmac(key.raw, head))}`;
}

/** ตรวจรูปแบบ + ลายเซ็น + อายุ (ยังไม่แตะ D1) · ผิด = throw sso_invalid / sso_expired */
export async function verifySsoCode(env: Pick<Env, "SSO_SHARED_KEY">, code: string, nowMs: number): Promise<SsoClaims> {
  const parts = code.split(".");
  if (code.length > 2048 || parts.length !== 4 || parts[0] !== "v1") throw invalid("sso_invalid");
  const [, kid, payload, sig] = parts;
  const key = ssoKeys(env).find((k) => k.kid === kid);
  if (!key) throw invalid("sso_invalid");
  const want = b64url(await hmac(key.raw, `v1.${kid}.${payload}`));
  if (!safeEqual(want, sig)) throw invalid("sso_invalid");
  let c: Partial<SsoClaims>;
  try {
    c = JSON.parse(new TextDecoder().decode(b64urlDecode(payload))) as Partial<SsoClaims>;
  } catch {
    throw invalid("sso_invalid");
  }
  if (typeof c.sub !== "string" || !/^[0-9A-Za-z_-]{1,255}$/.test(c.sub)) throw invalid("sso_invalid");
  if (c.email !== null && (typeof c.email !== "string" || c.email.length > 254 || !c.email.includes("@"))) throw invalid("sso_invalid");
  if (typeof c.ev !== "boolean" || typeof c.state !== "string" || typeof c.jti !== "string" || !Number.isInteger(c.exp)) throw invalid("sso_invalid");
  const now = Math.floor(nowMs / 1000);
  if (c.exp! < now - SKEW_S) throw invalid("sso_expired");
  if (c.exp! > now + SSO_CODE_MAX_S + SKEW_S) throw invalid("sso_invalid"); // shell ออก code อายุยาวเกิน = ไม่ยอม
  return { sub: c.sub, email: c.email ? c.email.trim().toLowerCase() : null, ev: c.ev, state: c.state, exp: c.exp!, jti: c.jti };
}

/** start: คืน URL ของ shell + ค่า state สำหรับ cookie */
export async function startSso(ctx: Ctx, next: string | null | undefined): Promise<{ url: string; state: string }> {
  const origin = shellOrigin(ctx.env);
  if (!origin || !ssoKeys(ctx.env).length) throw invalid("sso_disabled");
  const state = randomToken();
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
  return { url: u.toString(), state };
}

/** callback: ตรวจครบแล้วล็อกอิน · คืน userId + next */
export async function finishSso(ctx: Ctx, code: string, stateParam: string, cookieState: string | null): Promise<{ userId: string; next: string }> {
  const c = await verifySsoCode(ctx.env, code, ctx.now());
  // login CSRF: state ต้องมาจากเบราว์เซอร์นี้ (cookie) และตรงกับที่ shell เซ็นมา
  if (!cookieState || !safeEqual(cookieState, stateParam) || !safeEqual(c.state, stateParam)) throw invalid("sso_state_invalid");
  // ใช้ครั้งเดียว: ลบแถว state (code ผูก state → code ซ้ำ = ไม่มีแถว)
  const st = await first<{ next_path: string }>(
    ctx.db,
    "DELETE FROM oauth_states WHERE state = ? AND provider = ? AND expires_at > ? RETURNING next_path",
    await sha256(stateParam),
    SSO_PROVIDER,
    ctx.now(),
  );
  if (!st) throw invalid("sso_state_invalid");
  const userId = await loginWithIdentity(ctx, { provider: "google", providerAccountId: c.sub, email: c.email, emailVerified: c.ev });
  return { userId, next: safeNext(st.next_path) };
}

export const ssoStateCookie = (state: string) => `${SSO_COOKIE}=${state}; Path=/; Max-Age=${SSO_STATE_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
export const clearSsoCookie = () => `${SSO_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
