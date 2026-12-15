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
import { fcmJwt, fcmSendUrl, serviceAccount } from "../push/fcm";
import { isSuperAdmin } from "../safety/traffic";

export const FCM_HEALTH_TOPIC = "arena-health-check";
export type FcmHealthStatus = "ok" | "no_secret" | "auth_failed" | "send_failed";
export interface FcmHealth {
  status: FcmHealthStatus;
  /** HTTP status ของขั้นที่ล้ม (ไม่มี = ล้มก่อนยิง/ต่อไม่ได้) */
  http?: number;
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
  return checkFcm(ctx.env, f);
}
