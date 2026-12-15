/**
 * #call-push-fcm เพิ่ม 2 (Kelvin 15:49): บันทึกผลทดสอบสายเข้าทุกครั้ง + สรุปให้แอดมินตามรุ่นเครื่อง/Android
 * POST /api/push/test-call/result {callId, model, android, appVer, perms{notify, fullscreen, battery, ringtone}, delivered, rang, firstRun}
 * - callId ต้องเป็นสายทดสอบของผู้ใช้คนนี้ (UserHub) · ส่งซ้ำ = อัปเดตช่องที่ส่งมา (เช่นส่ง delivered ก่อน แล้วค่อย rang)
 * - รับเฉพาะฟิลด์ในรายการ (ไม่เก็บเบอร์/IMEI/ตำแหน่ง) · เก็บ 90 วัน
 * - #thai-midnight-stats (แผน v32 ทาง ก): เวลาเก็บแค่วัน (เที่ยงคืนไทย) · ring_at = เที่ยงคืนไทย (คอลัมน์ NOT NULL) · delivered_at = NULL
 *   latency_ms คำนวณจากเวลาจริงในหน่วยความจำก่อนปัด แล้วเก็บแค่ตัวเลขนี้
 */
import { requireAppAdmin, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, run } from "../db";
import { AppError, invalid } from "../errors";
import { hubOf } from "../hub";
import { thaiMidnight } from "../calls/mb-stats";

export const TEST_RESULT_RETENTION_DAYS = 90;
export const PERMS = ["notify", "fullscreen", "battery", "ringtone"] as const;
export type Perm = (typeof PERMS)[number];

const text = (v: unknown, max: number, re: RegExp, code: string): string | null => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") throw invalid(code);
  const s = v.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s || s.length > max || !re.test(s)) throw invalid(code);
  return s;
};
const bit = (v: unknown, code: string): 0 | 1 | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "boolean") throw invalid(code);
  return v ? 1 : 0;
};

export async function saveTestCallResult(ctx: Ctx, input: Record<string, unknown>) {
  const uid = requireUser(ctx);
  const callId = typeof input.callId === "string" && /^test-[a-z0-9-]{1,58}$/.test(input.callId) ? input.callId : null;
  if (!callId) throw invalid("invalid_call");
  const st = await hubOf(ctx.env, uid).testCallStatus(uid, callId);
  if (!st) throw new AppError("not_found", 404);
  const model = text(input.model, 80, /^[\p{L}\p{N} ._()+\-/,]+$/u, "invalid_model");
  const android = text(input.android, 20, /^[A-Za-z0-9 ._()+-]+$/, "invalid_android");
  const appVer = text(input.appVer, 40, /^[A-Za-z0-9._+-]+$/, "invalid_app_ver");
  const p = (input.perms && typeof input.perms === "object" ? input.perms : {}) as Record<string, unknown>;
  const perms = PERMS.map((k) => bit(p[k], "invalid_perms"));
  let delivered: number | null = null;
  if (input.delivered !== undefined && input.delivered !== null) {
    const d = Number(input.delivered);
    // เวลาถึงเครื่อง (ms epoch) · นาฬิกาเครื่องคลาดได้บ้าง แต่ต้องใกล้เวลาส่ง
    if (!Number.isFinite(d) || d < st.ring_at - 5 * 60_000 || d > st.ring_at + 60 * 60_000) throw invalid("invalid_delivered");
    delivered = Math.round(d);
  }
  const rang = bit(input.rang, "invalid_rang");
  const firstRun = bit(input.firstRun, "invalid_first_run");
  const day = thaiMidnight(ctx.now());
  await run(
    ctx.db,
    `INSERT INTO test_call_results (id, user_id, call_id, model, android, app_ver, perm_notify, perm_fullscreen, perm_battery, perm_ringtone,
       ring_at, delivered_at, latency_ms, rang, first_run, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
     ON CONFLICT (user_id, call_id) DO UPDATE SET
       model = coalesce(excluded.model, model), android = coalesce(excluded.android, android), app_ver = coalesce(excluded.app_ver, app_ver),
       perm_notify = coalesce(excluded.perm_notify, perm_notify), perm_fullscreen = coalesce(excluded.perm_fullscreen, perm_fullscreen),
       perm_battery = coalesce(excluded.perm_battery, perm_battery), perm_ringtone = coalesce(excluded.perm_ringtone, perm_ringtone),
       delivered_at = NULL, latency_ms = coalesce(excluded.latency_ms, latency_ms),
       rang = coalesce(excluded.rang, rang), first_run = coalesce(excluded.first_run, first_run), updated_at = excluded.updated_at`,
    crypto.randomUUID(),
    uid,
    callId,
    model,
    android,
    appVer,
    ...perms,
    thaiMidnight(st.ring_at),
    null,
    delivered === null ? null : Math.max(0, delivered - st.ring_at),
    rang,
    firstRun,
    day,
  );
  return { ok: true };
}

export interface TestCallSummaryRow {
  model: string;
  android: string;
  tests: number;
  /** % ที่ผู้ใช้ตอบว่าดัง (จากคนที่ตอบ) · null = ยังไม่มีใครตอบ */
  rangPct: number | null;
  answered: number;
  /** สิทธิ์ที่ไม่ผ่านบ่อยสุด + จำนวนครั้ง (null = ผ่านหมด/ไม่รู้) */
  topFail: { perm: Perm; n: number } | null;
  fails: Record<Perm, number>;
  avgLatencyMs: number | null;
}

/** เวลาเริ่มของช่วงเก็บ 90 วัน (เที่ยงคืนไทย) · สรุปแอดมินกับ cron ลบใช้เส้นเดียวกัน */
export const testResultsSince = (now: number) => thaiMidnight(now) - TEST_RESULT_RETENTION_DAYS * 86_400_000;

/** สรุปตามรุ่นเครื่อง + Android (90 วันล่าสุด) · แถวแรก = รวมทั้งหมด (model "*") */
export async function testCallSummary(ctx: Ctx): Promise<TestCallSummaryRow[]> {
  await requireAppAdmin(ctx);
  const since = testResultsSince(ctx.now());
  type Raw = { model: string; android: string; n: number; yes: number; ans: number; lat: number | null; notify: number; fullscreen: number; battery: number; ringtone: number };
  const cols = `count(*) AS n, coalesce(sum(rang = 1), 0) AS yes, coalesce(sum(rang IS NOT NULL), 0) AS ans, avg(latency_ms) AS lat,
    coalesce(sum(perm_notify = 0), 0) AS notify, coalesce(sum(perm_fullscreen = 0), 0) AS fullscreen,
    coalesce(sum(perm_battery = 0), 0) AS battery, coalesce(sum(perm_ringtone = 0), 0) AS ringtone`;
  const [total, rows] = await Promise.all([
    all<Raw>(ctx.db, `SELECT '*' AS model, '*' AS android, ${cols} FROM test_call_results WHERE created_at >= ?`, since),
    all<Raw>(
      ctx.db,
      `SELECT coalesce(model, '?') AS model, coalesce(android, '?') AS android, ${cols} FROM test_call_results WHERE created_at >= ?
       GROUP BY 1, 2 ORDER BY n DESC, model LIMIT 200`,
      since,
    ),
  ]);
  return [...total.filter((r) => r.n > 0), ...rows].map((r) => {
    const fails = Object.fromEntries(PERMS.map((k) => [k, r[k]])) as Record<Perm, number>;
    const top = PERMS.reduce<{ perm: Perm; n: number } | null>((b, k) => (fails[k] > (b?.n ?? 0) ? { perm: k, n: fails[k] } : b), null);
    return {
      model: r.model,
      android: r.android,
      tests: r.n,
      answered: r.ans,
      rangPct: r.ans ? Math.round((r.yes / r.ans) * 100) : null,
      topFail: top,
      fails,
      avgLatencyMs: r.lat === null ? null : Math.round(r.lat),
    };
  });
}

/** cron: เกิน 90 วัน = ลบ */
export async function cleanupTestCallResults(ctx: Ctx) {
  await run(ctx.db, "DELETE FROM test_call_results WHERE created_at < ?", testResultsSince(ctx.now()));
}
