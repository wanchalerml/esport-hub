/**
 * #push-skip-reason (แผน v42 · ac5 Kelvin 20 ธ.ค. 23:32): ผลการตัดสินใจ push สายเข้าครั้งล่าสุดต่อคนรับ (1 แถว/บัญชี · ตาราง call_push_last)
 * เขียนจาก ChatRoom DO ตอนสายเริ่มดัง + หลังส่งรอบแรก · อ่านได้เฉพาะบัญชีตัวเอง (GET /api/push → lastCallPush)
 * ไม่เก็บ token / ชื่อคนโทร / id คนโทร · บันทึกล้มต้องไม่ทำให้สายล้ม (catch เงียบ)
 * PR นี้ไม่เปลี่ยนว่าจะส่ง push หรือไม่ (#call-push-always ยังรอ Kelvin ตัดสิน)
 */
import type { PushStats } from "./push";

export type CallPushResult = "queued" | "sent" | "skip-open-page" | "skip-no-device" | `fail-${string}`;
export interface LastCallPush {
  at: number;
  callId: string;
  result: CallPushResult;
  /** เปิดห้องนี้อยู่ (ตอนเริ่มดัง) */
  here: boolean;
  /** จำนวนหน้า/แท็บแอปอื่นที่ "เห็นอยู่" ตอนเริ่มดัง (UserHub) */
  hubs: number;
  /** เครื่องที่ส่งสำเร็จ (รอบแรก) */
  devicesOk: number;
}

const SAFE = /^[A-Za-z0-9_]{1,40}$/;

/** ผลหลังส่งรอบแรก: สำเร็จ ≥1 เครื่อง = sent · ไม่มีเครื่องเลย = skip-no-device · ไม่งั้น fail-<รหัสแรก> */
export function resultFromStats(s: PushStats): CallPushResult {
  if (s.ok > 0) return "sent";
  if (s.web + s.fcm === 0) return "skip-no-device";
  const code = Object.keys(s.errors ?? {}).find((k) => SAFE.test(k));
  return `fail-${code ?? "unknown"}`;
}

export async function recordCallPush(db: D1Database, uid: string, callId: string, v: { result: CallPushResult; here?: boolean; hubs?: number; devicesOk?: number }, at = Date.now()) {
  await db
    .prepare(
      `INSERT INTO call_push_last (user_id, call_id, result, here, hubs, devices_ok, rang_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET call_id = excluded.call_id, result = excluded.result, here = excluded.here, hubs = excluded.hubs, devices_ok = excluded.devices_ok, rang_at = excluded.rang_at`,
    )
    .bind(uid, callId.slice(0, 64), v.result.slice(0, 48), v.here ? 1 : 0, Math.max(0, v.hubs ?? 0), Math.max(0, v.devicesOk ?? 0), at)
    .run()
    .catch(() => {}); // ช่วง D1 อ่านอย่างเดียว/ยังไม่ migrate = ข้าม · สายต้องดังต่อ
}

/** อัปเดตผลหลังส่งรอบแรก (เฉพาะสายเดียวกันที่ยังเป็นแถวล่าสุด) */
export async function settleCallPush(db: D1Database, uid: string, callId: string, result: CallPushResult, devicesOk: number, extra: { here?: boolean } = {}) {
  await db
    .prepare(`UPDATE call_push_last SET result = ?, devices_ok = ?${extra.here ? ", here = 1" : ""} WHERE user_id = ? AND call_id = ?`)
    .bind(result.slice(0, 48), Math.max(0, devicesOk), uid, callId.slice(0, 64))
    .run()
    .catch(() => {});
}

export async function lastCallPush(db: D1Database, uid: string): Promise<LastCallPush | null> {
  const r = await db
    .prepare("SELECT call_id, result, here, hubs, devices_ok, rang_at FROM call_push_last WHERE user_id = ?")
    .bind(uid)
    .first<{ call_id: string; result: string; here: number; hubs: number; devices_ok: number; rang_at: number }>()
    .catch(() => null);
  if (!r) return null;
  return { at: r.rang_at, callId: r.call_id, result: r.result as CallPushResult, here: r.here === 1, hubs: r.hubs, devicesOk: r.devices_ok };
}
