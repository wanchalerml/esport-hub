/**
 * #call-push-fcm (Kelvin 15:22): ส่ง FCM HTTP v1 ให้แอป Android (Capacitor · com.aaiixz.arena) ที่รับ web push ไม่ได้
 * - secret FCM_SERVICE_ACCOUNT = JSON ของ service account (Firebase › Project settings › Service accounts) · Kelvin ใส่เองที่ Cloudflare
 *   ไม่มี/ผิดรูป = ข้าม FCM เงียบ ๆ (web push ทำงานเหมือนเดิม)
 * - access token: JWT RS256 เซ็นด้วย WebCrypto → oauth2 token (อายุ 1 ชม.) · cache ในหน่วยความจำของ isolate จนเหลือ < 2 นาที
 * - ส่งแบบ data-only (แอปวาดแจ้งเตือน/จอสายเข้าเอง) · ค่าทุกช่องเป็น string ตามข้อกำหนดของ FCM
 * - token ตาย: 404 UNREGISTERED · 400 INVALID_ARGUMENT ที่บอกว่า registration token ผิด = ให้ผู้เรียกลบ
 */
import { b64u } from "./webpush";

export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
export const FCM_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const fcmSendUrl = (project: string) => `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`;

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

/** อ่าน secret (JSON ทั้งก้อน) · ผิดรูป = null (ข้าม FCM) */
export function serviceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!j.project_id || !j.client_email || !j.private_key?.includes("PRIVATE KEY")) return null;
    // ตั้ง token_uri เป็นของ Google เสมอ (ไม่ยิง access ไปที่อื่นตามค่าใน JSON)
    return { project_id: j.project_id, client_email: j.client_email, private_key: j.private_key, token_uri: FCM_TOKEN_URI };
  } catch {
    return null;
  }
}

const te = new TextEncoder();
const keyCache = new Map<string, CryptoKey>();
const tokenCache = new Map<string, { token: string; exp: number }>();
/** เทสต์: ล้าง cache */
export function resetFcmCache() {
  keyCache.clear();
  tokenCache.clear();
}

async function signingKey(sa: ServiceAccount, fresh = false): Promise<CryptoKey> {
  const hit = fresh ? undefined : keyCache.get(sa.client_email);
  if (hit) return hit;
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  if (!fresh) keyCache.set(sa.client_email, key);
  return key;
}

/** JWT RS256 สำหรับแลก access token (iss = service account · aud = token uri · อายุ 1 ชม.) · fresh = นำเข้าคีย์ใหม่ไม่ใช้ cache (#fcm-secret-smoke) */
export async function fcmJwt(sa: ServiceAccount, now = Date.now(), fresh = false): Promise<string> {
  const iat = Math.floor(now / 1000);
  const part = (o: object) => b64u.enc(te.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: sa.client_email, scope: FCM_SCOPE, aud: sa.token_uri, iat, exp: iat + 3600 })}`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await signingKey(sa, fresh), te.encode(unsigned)));
  return `${unsigned}.${b64u.enc(sig)}`;
}

export async function fcmAccessToken(sa: ServiceAccount, f: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  const hit = tokenCache.get(sa.client_email);
  if (hit && hit.exp - 120_000 > now) return hit.token;
  const res = await f(sa.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${await fcmJwt(sa, now)}`,
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) return null;
  tokenCache.set(sa.client_email, { token: j.access_token, exp: now + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

export interface FcmMessage {
  /** ทุกค่าเป็น string (FCM data) */
  data: Record<string, string>;
  /** วินาที (สายเข้า 45 · ข้อความ 86400) */
  ttl: number;
  /** แทนที่ข้อความที่ยังไม่ถึงเครื่อง (สาย = call-<id> · ข้อความ = ห้อง) */
  collapseKey?: string;
  high?: boolean;
}
export type FcmResult = "ok" | "gone" | "error";

export interface FcmOutcome {
  result: FcmResult;
  /** HTTP status ของ FCM (ไม่มี = ต่อไม่ได้) */
  http?: number;
  /** รหัสข้อผิดพลาดที่ปลอดภัยจะแสดง (error.details[].errorCode / error.status · เฉพาะ A–Z 0-9 _ · ไม่มีข้อความดิบจาก Google) */
  code?: string;
  /** #call-fcm-reserved-key: INVALID_ARGUMENT ที่ไม่ใช่เรื่อง token → ชื่อ field/key ที่ Google ชี้ (เฉพาะชื่อ · ไม่มี token/ข้อความเต็ม) สำหรับ log */
  detail?: string;
}
const SAFE_CODE = /^[A-Z][A-Z0-9_]{1,39}$/;

/**
 * #call-fcm-reserved-key: key ที่ FCM สงวนไว้ใน data (เอกสาร FCM HTTP v1 Message.data:
 * "from", "message_type", ขึ้นต้น "google." / "gcm.notification.") · กันกว้างกว่า: ขึ้นต้น google / gcm ทุกแบบ
 * ใช้ key สงวน = Google ตอบ 400 INVALID_ARGUMENT → ข้อความนั้นไม่ถึงเครื่อง
 */
export function fcmReservedKeys(data: Record<string, string>): string[] {
  return Object.keys(data).filter((k) => k === "from" || k === "message_type" || /^(google|gcm)/i.test(k));
}

const SAFE_NAME = /^[A-Za-z0-9_.[\]-]{1,80}$/;
/** ดึงเฉพาะชื่อ field (BadRequest.fieldViolations[].field) หรือชื่อ key ที่ข้อความ Google อ้าง · ไม่คืนข้อความเต็ม */
export function safeFcmDetail(err: { message?: string; details?: { fieldViolations?: { field?: string }[] }[] } | undefined): string | undefined {
  const names = new Set<string>();
  for (const d of err?.details ?? []) for (const v of d.fieldViolations ?? []) if (v.field && SAFE_NAME.test(v.field)) names.add(v.field);
  const m = (err?.message ?? "").match(/(?:payload key|data key|reserved (?:key|word))\W{0,3}([A-Za-z0-9_.-]{1,40})/i);
  if (m) names.add(`key=${m[1]}`);
  return names.size ? [...names].slice(0, 3).join(",") : undefined;
}

/** #fcm-send-error-visible: ส่ง 1 เครื่อง + บอกเหตุผลที่ไม่ ok (รหัสอย่างเดียว) · gone = token ตาย (ผู้เรียกลบ — พฤติกรรมเดิม) */
export async function sendFcmDetailed(f: typeof fetch, sa: ServiceAccount, access: string, token: string, m: FcmMessage, validateOnly = false): Promise<FcmOutcome> {
  // key สงวน = Google ปฏิเสธแน่นอน → ไม่ยิง · บอกชื่อ key (ของเราเอง ไม่ใช่ข้อมูลผู้ใช้)
  const reserved = fcmReservedKeys(m.data);
  if (reserved.length) return { result: "error", code: "RESERVED_KEY", detail: `key=${reserved.join(",")}` };
  const res = await f(fcmSendUrl(sa.project_id), {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
    body: JSON.stringify({
      ...(validateOnly ? { validate_only: true } : {}),
      message: {
        token,
        data: m.data,
        android: { priority: m.high ? "HIGH" : "NORMAL", ttl: `${Math.max(0, Math.round(m.ttl))}s`, ...(m.collapseKey ? { collapse_key: m.collapseKey.slice(0, 100) } : {}) },
      },
    }),
  });
  if (res.ok) return { result: "ok", http: res.status };
  const err = ((await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string; details?: { errorCode?: string; fieldViolations?: { field?: string }[] }[] } }).error;
  const raw = err?.details?.find((d) => d.errorCode)?.errorCode ?? err?.status;
  const code = raw && SAFE_CODE.test(raw) ? raw : `HTTP_${res.status}`;
  const base = { http: res.status, code };
  if (res.status === 404 || raw === "UNREGISTERED") return { result: "gone", ...base };
  // INVALID_ARGUMENT ลบเฉพาะที่ FCM บอกว่า token ผิด (payload ผิดของเราเองต้องไม่ลบ token ทุกเครื่อง)
  if (raw === "INVALID_ARGUMENT" && /registration token/i.test(err?.message ?? "")) return { result: "gone", ...base };
  // INVALID_ARGUMENT อื่น = payload ของเราผิด → บอกชื่อ field/key ที่ Google ชี้ (log เท่านั้น)
  if (raw === "INVALID_ARGUMENT") {
    const detail = safeFcmDetail(err);
    if (detail) return { result: "error", ...base, detail };
  }
  return { result: "error", ...base };
}

/** ส่ง 1 เครื่อง · gone = token ตาย (ผู้เรียกลบ) */
export async function sendFcm(f: typeof fetch, sa: ServiceAccount, access: string, token: string, m: FcmMessage): Promise<FcmResult> {
  return (await sendFcmDetailed(f, sa, access, token, m)).result;
}
