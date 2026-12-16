/**
 * #reviewer-contract-v2: code ทางกลับ แชท → shell (เซสชัน shell ของผู้ตรวจ Google Play) · สัญญา docs/reviewer-login-contract.md
 * `v1r.<payload>.<sig>` · HMAC-SHA256(SSO_SHARED_KEY, "arena-sso-reviewer.v1." + payload) · prefix ต่างจากขาเข้า (`arena-sso.v1.`) → ใช้ข้ามทางไม่ได้
 * verifyReviewerCode = ตัวอ้างอิงที่ shell ต้องทำเหมือนกัน (เวกเตอร์ร่วม docs/sso-vectors.json)
 */
import type { Env } from "../env";
import { b64url, safeEqual } from "./crypto";
import { SSO_AUD, SSO_CODE_MAX_S, ssoKeys } from "./sso";

export const REVIEWER_SUB_PREFIX = "reviewer:";
export const REVIEWER_CODE_PREFIX = "arena-sso-reviewer.v1.";
const SKEW_S = 5;
const CODE_RE = /^v1r\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/;
const enc = new TextEncoder();

export type ReviewerPayload = { iss: string; aud: string; sub: string; email: string; kind: "reviewer"; iat: number; exp: number; jti: string };

const hmacKey = (raw: Uint8Array<ArrayBuffer>, use: "sign" | "verify") => crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [use]);
const b64urlDecode = (s: string): Uint8Array<ArrayBuffer> => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/** ฝั่งแชท (ผู้ออก) — ใช้ key ปัจจุบันเท่านั้น · ใช้ในเทสต์เวกเตอร์ด้วย */
export async function signReviewerCode(key: string, payloadJson: string): Promise<string> {
  const payload = b64url(enc.encode(payloadJson));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(new Uint8Array(enc.encode(key)), "sign"), enc.encode(`${REVIEWER_CODE_PREFIX}${payload}`));
  return `v1r.${payload}.${b64url(new Uint8Array(sig))}`;
}

/** อายุ code = 60 วิ · aud = origin ของ shell · sub = reviewer:<user id> */
export async function issueReviewerCode(env: Pick<Env, "SSO_SHARED_KEY">, shellOrigin: string, userId: string, email: string, nowMs: number): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const p: ReviewerPayload = { iss: SSO_AUD, aud: shellOrigin, sub: `${REVIEWER_SUB_PREFIX}${userId}`, email, kind: "reviewer", iat, exp: iat + SSO_CODE_MAX_S, jti: b64url(crypto.getRandomValues(new Uint8Array(16))) };
  return signReviewerCode(String(env.SSO_SHARED_KEY), JSON.stringify(p));
}

/** ตัวอ้างอิงฝั่ง shell: ลายเซ็น (key ปัจจุบัน/ก่อนหน้า) + ช่องตามสัญญา · ไม่ตรวจ jti (shell เก็บเอง) · ผิด = null */
export async function verifyReviewerCode(
  env: Pick<Env, "SSO_SHARED_KEY" | "SSO_SHARED_KEY_PREV">,
  code: string,
  expect: { aud: string },
  nowMs: number,
): Promise<ReviewerPayload | null> {
  const m = code.length <= 2048 ? CODE_RE.exec(code) : null;
  if (!m) return null;
  const msg = enc.encode(`${REVIEWER_CODE_PREFIX}${m[1]}`);
  const sig = b64urlDecode(m[2]);
  let ok = false;
  for (const k of ssoKeys(env)) if (await crypto.subtle.verify("HMAC", await hmacKey(k, "verify"), sig, msg)) ok = true;
  if (!ok) return null;
  let p: Partial<ReviewerPayload>;
  try {
    p = JSON.parse(new TextDecoder().decode(b64urlDecode(m[1]))) as Partial<ReviewerPayload>;
  } catch {
    return null;
  }
  if (!p || typeof p !== "object") return null;
  if (p.iss !== SSO_AUD || p.aud !== expect.aud || p.kind !== "reviewer") return null;
  if (typeof p.sub !== "string" || !p.sub.startsWith(REVIEWER_SUB_PREFIX) || p.sub.length <= REVIEWER_SUB_PREFIX.length || p.sub.length > 255) return null;
  if (typeof p.email !== "string" || !p.email.includes("@") || p.email.length > 254) return null;
  if (typeof p.jti !== "string" || p.jti.length < 16) return null;
  if (typeof p.iat !== "number" || typeof p.exp !== "number" || p.exp - p.iat > SSO_CODE_MAX_S || p.exp < Math.floor(nowMs / 1000) - SKEW_S) return null;
  if (!safeEqual(p.kind, "reviewer")) return null;
  return p as ReviewerPayload;
}
