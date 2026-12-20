/**
 * #fcm-secret-smoke: ตรวจว่า FCM_SERVICE_ACCOUNT (Worker secret) ใช้ได้จริง โดยไม่มีใครได้รับข้อความ
 * (ก) นำเข้าคีย์ + แลก access token กับ Google ใหม่ทุกครั้ง (ไม่ใช้ cache → คีย์ถูกเปลี่ยน/เพิกถอนก็เห็นทันที)
 * (ข) FCM v1 messages:send แบบ validate_only:true ไป topic ทดสอบ (Google ตรวจสิทธิ์ + รูปข้อความ แต่ไม่ส่งจริง)
 * คืนแค่ ok / no_secret / auth_failed / send_failed + http (ตัวเลข) · ห้ามคืนหรือ log ค่า secret, project, อีเมล หรือ token
 * เรียกได้ 2 ทาง: super admin (session) หรือ GitHub Actions หลัง deploy (Bearer REPORT_DEPLOY_KEY เดิม ไม่เพิ่ม secret)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { forbidden } from "../errors";
import { fcmAccessToken, fcmJwt, fcmSendUrl, sendFcmDetailed, serviceAccount } from "../push/fcm";
import { isSuperAdmin } from "../safety/traffic";

export const FCM_HEALTH_TOPIC = "arena-health-check";
export type FcmHealthStatus = "ok" | "no_secret" | "auth_failed" | "send_failed";
export interface FcmHealth {
  status: FcmHealthStatus;
  /** HTTP status ของขั้นที่ล้ม (ไม่มี = ล้มก่อนยิง/ต่อไม่ได้) */
  http?: number;
  /** #fcm-health-project-id: project_id ของ service account (ไม่ใช่ secret · แสดงเฉพาะทางหน้า super admin · ห้ามใส่ค่าอื่นใน JSON) */
  project?: string;
}

export async function checkFcm(env: Pick<Env, "FCM_SERVICE_ACCOUNT">, f: typeof fetch = fetch): Promise<FcmHealth> {
  if (!env.FCM_SERVICE_ACCOUNT) return { status: "no_secret" };
  const sa = serviceAccount(env.FCM_SERVICE_ACCOUNT);
  if (!sa) return { status: "auth_failed" }; // ตั้งแล้วแต่ JSON ผิดรูป/ไม่ครบ
  // (ก) access token
  let access: string | undefined;
  try {
    const res = await f(sa.token_uri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${await fcmJwt(sa, Date.now(), true)}`,
    });
    if (!res.ok) return { status: "auth_failed", http: res.status };
    access = ((await res.json().catch(() => ({}))) as { access_token?: string }).access_token;
    if (!access) return { status: "auth_failed", http: res.status };
  } catch {
    return { status: "auth_failed" }; // private key นำเข้าไม่ได้ / ต่อ Google ไม่ได้
  }
  // (ข) validate_only → ไม่มีเครื่องไหนได้รับ
  try {
    const res = await f(fcmSendUrl(sa.project_id), {
      method: "POST",
      headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
      body: JSON.stringify({ validate_only: true, message: { topic: FCM_HEALTH_TOPIC, data: { t: "health" }, android: { priority: "NORMAL", ttl: "0s" } } }),
    });
    return res.ok ? { status: "ok" } : { status: "send_failed", http: res.status };
  } catch {
    return { status: "send_failed" };
  }
}

/** หน้า/คำสั่งของ super admin เท่านั้น */
export async function fcmHealthForAdmin(ctx: Ctx, f: typeof fetch = fetch): Promise<FcmHealth> {
  requireUser(ctx);
  if (!(await isSuperAdmin(ctx))) throw forbidden("super_admin_only");
  const h = await checkFcm(ctx.env, f);
  const project = serviceAccount(ctx.env.FCM_SERVICE_ACCOUNT)?.project_id;
  return project ? { ...h, project } : h;
}

/** #fcm-dry-run-validation: ผลตรวจต่อเครื่อง (รหัสอย่างเดียว · ไม่มี token) */
export interface FcmDryDevice {
  app: string | null;
  ver: string | null;
  ok: boolean;
  http?: number;
  code?: string;
}
export interface FcmDryRun {
  status: "ok" | "no_secret" | "auth_failed" | "no_devices" | "send_failed";
  /** project_id ของคีย์ service account (ไม่ใช่ความลับ · แสดงเฉพาะ super admin เพื่อเทียบกับโปรเจกต์ใน google-services.json) */
  project?: string;
  http?: number;
  devices: FcmDryDevice[];
}

/**
 * ยิง messages:send validate_only:true ไป "token ของ super admin เอง" (ไม่มีข้อความถึงเครื่องไหน · ไม่ลบ token แม้ UNREGISTERED)
 * แสดง ok/รหัส (errorCode/status) + project_id ของคีย์ → เห็น SENDER_ID_MISMATCH / PERMISSION_DENIED ทันที
 */
export async function fcmDryRunForAdmin(ctx: Ctx, f: typeof fetch = fetch): Promise<FcmDryRun> {
  const uid = requireUser(ctx);
  if (!(await isSuperAdmin(ctx))) throw forbidden("super_admin_only");
  if (!ctx.env.FCM_SERVICE_ACCOUNT) return { status: "no_secret", devices: [] };
  const sa = serviceAccount(ctx.env.FCM_SERVICE_ACCOUNT);
  if (!sa) return { status: "auth_failed", devices: [] };
  const rows = await ctx.env.DB.prepare("SELECT token, app, ver FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10")
    .bind(uid)
    .all<{ token: string; app: string | null; ver: string | null }>();
  let access: string | undefined;
  try {
    const res = await f(sa.token_uri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${await fcmJwt(sa, Date.now(), true)}`,
    });
    if (!res.ok) return { status: "auth_failed", project: sa.project_id, http: res.status, devices: [] };
    access = ((await res.json().catch(() => ({}))) as { access_token?: string }).access_token;
  } catch {
    return { status: "auth_failed", project: sa.project_id, devices: [] };
  }
  if (!access) return { status: "auth_failed", project: sa.project_id, devices: [] };
  if (!rows.results.length) return { status: "no_devices", project: sa.project_id, devices: [] };
  const devices: FcmDryDevice[] = [];
  for (const r of rows.results) {
    try {
      const out = await sendFcmDetailed(f, sa, access, r.token, { data: { t: "health" }, ttl: 0 }, true);
      devices.push({ app: r.app, ver: r.ver, ok: out.result === "ok", http: out.http, ...(out.result === "ok" ? {} : { code: out.code }) });
    } catch {
      devices.push({ app: r.app, ver: r.ver, ok: false, code: "fetch_failed" });
    }
  }
  return { status: devices.every((d) => d.ok) ? "ok" : "send_failed", project: sa.project_id, devices };
}

// ═════════════ #fcm-project-endpoint (superapp-v41-02): GET /api/push/fcm-project ═════════════

/** โปรเจกต์ Firebase ที่แอป Android (google-services.json) ใช้ · ต่างกัน = SENDER_ID_MISMATCH */
export const FCM_EXPECTED_PROJECT = "hashbx-apps";
export const FCM_PROJECT_RATE = 6; // ครั้ง/นาที/IP
export const FCM_PROJECT_CACHE_MS = 5 * 60_000;

export interface FcmProjectDevice {
  /** sha256(token) 12 ตัวแรก (ไม่ใช่ token) */
  id_hash: string;
  status: "ok" | "error";
  error_code: string | null;
  /** #apk-project-check: projectId ที่ APK ส่งมาตอนลงทะเบียน (null = แอปรุ่นเก่า) */
  apk_project: string | null;
  /** apk_project === project_id ของเซิร์ฟเวอร์ */
  apk_match: boolean;
}
export interface FcmProject {
  project_id: string | null;
  expected: string;
  match: boolean;
  checked_at: number;
  /** มีเฉพาะเมื่อล็อกอินแชทอยู่ (validate_only ไป token ของตัวเองเท่านั้น) */
  devices?: FcmProjectDevice[];
}

let projectCache: { raw: string | undefined; project: string | null; at: number } | null = null;
const hits = new Map<string, number[]>();
/** เทสต์: ล้าง cache + ตัวนับ */
export function resetFcmProjectState() {
  projectCache = null;
  hits.clear();
}

/** ≤ 6 ครั้ง/นาที/IP (นับใน isolate · ไม่มี IP = นับรวมใน "?") */
export function fcmProjectRateOk(ip: string | null | undefined, now = Date.now()): boolean {
  const k = ip || "?";
  const arr = (hits.get(k) ?? []).filter((t) => now - t < 60_000);
  if (arr.length >= FCM_PROJECT_RATE) {
    hits.set(k, arr);
    return false;
  }
  arr.push(now);
  hits.set(k, arr);
  if (hits.size > 5000) hits.clear(); // กันหน่วยความจำโต
  return true;
}

/** project_id ของ FCM_SERVICE_ACCOUNT (cache 5 นาที · secret เปลี่ยน = อ่านใหม่) · ไม่คืนค่าอื่นใน JSON */
export function fcmProjectId(env: Pick<Env, "FCM_SERVICE_ACCOUNT">, now = Date.now()): string | null {
  const raw = env.FCM_SERVICE_ACCOUNT;
  if (projectCache && projectCache.raw === raw && now - projectCache.at < FCM_PROJECT_CACHE_MS) return projectCache.project;
  const project = serviceAccount(raw)?.project_id ?? null;
  projectCache = { raw, project, at: now };
  return project;
}

async function idHash(token: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(d.slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fcmProject(ctx: Ctx, f: typeof fetch = fetch, now = Date.now()): Promise<FcmProject> {
  const project_id = fcmProjectId(ctx.env, now);
  const out: FcmProject = { project_id, expected: FCM_EXPECTED_PROJECT, match: project_id === FCM_EXPECTED_PROJECT, checked_at: now };
  if (!ctx.userId) return out;
  out.devices = [];
  const rows = await ctx.env.DB.prepare("SELECT token, apk_project FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10").bind(ctx.userId).all<{ token: string; apk_project: string | null }>();
  if (!rows.results.length) return out;
  const sa = serviceAccount(ctx.env.FCM_SERVICE_ACCOUNT);
  const access = sa ? await fcmAccessToken(sa, f, now).catch(() => null) : null;
  for (const r of rows.results) {
    const id_hash = await idHash(r.token);
    const apk = { apk_project: r.apk_project, apk_match: r.apk_project !== null && r.apk_project === project_id };
    if (!sa || !access) {
      out.devices.push({ id_hash, status: "error", error_code: sa ? "no_access_token" : "no_secret", ...apk });
      continue;
    }
    try {
      const o = await sendFcmDetailed(f, sa, access, r.token, { data: { t: "health" }, ttl: 0 }, true);
      out.devices.push({ id_hash, status: o.result === "ok" ? "ok" : "error", error_code: o.result === "ok" ? null : (o.code ?? "error"), ...apk });
    } catch {
      out.devices.push({ id_hash, status: "error", error_code: "fetch_failed", ...apk });
    }
  }
  return out;
}
