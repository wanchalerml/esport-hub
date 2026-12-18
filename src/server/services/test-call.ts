/**
 * #call-push-fcm (Kelvin 15:35): ปุ่ม "ทดสอบสายเข้า (10 วิ)" — โทรหาตัวเองเท่านั้น
 * POST /api/push/test-call → UserHub ของผู้ใช้ตั้ง alarm 10 วิ (ให้ล็อกจอ/ปิดแอปทัน) → ส่งสายทดสอบ (web push + FCM) ทุกเครื่องของผู้ใช้คนนี้
 * payload เหมือนสายจริง + test · กดรับ = หน้าผล (/settings/notifications?testcall=<id>) ไม่เปิด WebRTC · ครบ 45 วิ = call_end
 * ≤ 3 ครั้ง/10 นาที/ผู้ใช้ · ไม่มีช่องทางระบุผู้รับ (ใช้โทรหาคนอื่นไม่ได้)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { first } from "../db";
import { AppError, invalid } from "../errors";
import { hubOf } from "../hub";
import { fcmAccount, pushKeys, pushOn } from "./push";

export const TEST_CALL_ROOM = "push-test";
export const TEST_CALL_DELAY_MS = 10_000;
/** เท่ากับสายจริง (RING_TIMEOUT_MS · MAX_RING_MS · TTL FCM 45 วิ) */
export const TEST_CALL_RING_MS = 45_000;
export const TEST_CALL_LIMIT = 3;
export const TEST_CALL_WINDOW_MS = 10 * 60_000;

export interface TestCallStatus {
  id: string;
  /** waiting = รอ 10 วิ · ringing = ส่งแล้ว กำลังดัง · ended = จบ */
  state: "waiting" | "ringing" | "ended";
  ring_at: number;
  end_at: number;
  /** เครื่องที่พยายามส่ง (web + fcm) · sent = ส่งสำเร็จ (push service/FCM ตอบรับ) */
  devices: number;
  sent: number;
  web: number;
  fcm: number;
  ended: "answered" | "declined" | "timeout" | null;
  answered_at: number | null;
  /** #fcm-send-error-visible: รหัสที่ FCM ส่งไม่สำเร็จ → จำนวนเครื่อง (เช่น {"SENDER_ID_MISMATCH":1} · รหัสอย่างเดียว ไม่มี token/ข้อความดิบ) · ยังไม่ถึงเวลาส่ง = {} */
  fcmErrors: Record<string, number>;
  /** ทดสอบได้อีกกี่ครั้งใน 10 นาทีนี้ */
  remaining: number;
}

export async function startTestCall(ctx: Ctx): Promise<TestCallStatus & { registered: number }> {
  const uid = requireUser(ctx);
  if (!pushOn(ctx.env)) throw invalid("push_disabled");
  const p = await first<{ calls: number }>(ctx.db, "SELECT calls FROM push_prefs WHERE user_id = ?", uid);
  if (p && p.calls !== 1) throw invalid("calls_off");
  const web = !!pushKeys(ctx.env);
  const fcm = !!fcmAccount(ctx.env);
  const n = await first<{ w: number; f: number }>(
    ctx.db,
    "SELECT (SELECT count(*) FROM push_subscriptions WHERE user_id = ?1) AS w, (SELECT count(*) FROM fcm_tokens WHERE user_id = ?1) AS f",
    uid,
  );
  const registered = (web ? (n?.w ?? 0) : 0) + (fcm ? (n?.f ?? 0) : 0);
  if (!registered) throw invalid("no_devices");
  const r = await hubOf(ctx.env, uid).startTestCall(uid);
  if (r === "rate_limited") throw new AppError("rate_limited", 429);
  return { ...r, registered };
}

export async function testCallStatus(ctx: Ctx, id: string | null): Promise<TestCallStatus | null> {
  const uid = requireUser(ctx);
  return hubOf(ctx.env, uid).testCallStatus(uid, id ? id.slice(0, 64) : null);
}

export async function endTestCall(ctx: Ctx, id: string, reason: "answered" | "declined"): Promise<TestCallStatus> {
  const uid = requireUser(ctx);
  const r = await hubOf(ctx.env, uid).endTestCall(uid, String(id).slice(0, 64), reason);
  if (!r) throw new AppError("not_found", 404);
  return r;
}
