/**
 * #user-total-api (issue #243): ยอดผู้ใช้สะสมให้หน้าหลักของแอปอ่าน — ไม่ต้องล็อกอิน · ไม่แตะ cookie
 * - นับบัญชีใน users ที่ยังมีอยู่ (ลบบัญชี = แถวหายไปแล้ว) หักบัญชีผู้ตรวจ Play และบัญชีทดสอบที่โค้ดรู้จัก · ห้ามบวก/ปัด/ใส่เลขเริ่มต้น
 * - คืนแค่ total + as_of · ห้ามแยกอายุ ประเทศ ช่องทาง หรือรายวัน
 * - เก็บผล 1 ชั่วโมง: หน่วยความจำของ isolate → Cache API (ต่อศูนย์ข้อมูล) → D1 · คำขอพร้อมกันรอผลของคำขอแรก
 * - D1 พัง/ช้า = 503 (พัก 15 วิก่อนลองใหม่) ห้ามคืน 0
 */
import { PREVIEW_ACCOUNTS } from "../auth/preview-login";
import { REVIEWER_DEFAULT_EMAILS, reviewerEmails } from "../auth/reviewer-emails";
import { first } from "../db";
import type { Env } from "../env";
import { AppError } from "../errors";

export interface UserTotal {
  total: number;
  as_of: string;
}
export const USER_TOTAL_TTL_MS = 3600_000;
export const USER_TOTAL_TIMEOUT_MS = 2_000;
export const USER_TOTAL_RETRY_MS = 15_000;
/** key คงที่ → ใส่ ?x=สุ่ม แล้วก็ยังได้ผลที่เก็บไว้ */
const CACHE_KEY = "https://user-total.internal/v1";

let memo: UserTotal | null = null;
/** เวลาจริงที่คำขอหนึ่งเริ่มนับ · ไม่แชร์ promise ข้ามคำขอ (Workers: คำขอแรกถูกยกเลิก = promise ค้างตลอด) */
let loadingAt = -Infinity;
let failedAt = -Infinity;

const fresh = (v: UserTotal | null, now: number): v is UserTotal => {
  if (!v || !Number.isInteger(v.total)) return false;
  const age = now - Date.parse(v.as_of);
  return age >= 0 && age < USER_TOTAL_TTL_MS;
};
const unavailable = () => new AppError("user_total_unavailable", 503);

/** อีเมลที่ไม่ใช่ผู้ใช้จริง (นอกจากนี้ทุกอีเมลโดเมน .invalid = บัญชีทดสอบ เช่นเพื่อนของผู้ตรวจ) */
const testEmails = (env: Env) => [...new Set([...REVIEWER_DEFAULT_EMAILS, ...reviewerEmails(env), ...PREVIEW_ACCOUNTS.map((a) => a.email)])];

async function count(env: Env): Promise<number> {
  const skip = testEmails(env);
  const r = await first<{ n: number }>(
    env.DB,
    `SELECT count(*) AS n FROM users WHERE email IS NULL OR (email NOT LIKE '%.invalid' AND email NOT IN (${skip.map(() => "?").join(",")}))`,
    ...skip,
  );
  if (!r || !Number.isInteger(r.n)) throw unavailable();
  return r.n;
}

async function load(env: Env, now: number): Promise<UserTotal> {
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const hit = (await cache?.match(CACHE_KEY).then((r) => r?.json<UserTotal>()).catch(() => null)) ?? null;
  if (fresh(hit, now)) return hit;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const slow = new Promise<never>((_, bad) => (timer = setTimeout(() => bad(unavailable()), USER_TOTAL_TIMEOUT_MS)));
    const v: UserTotal = { total: await Promise.race([count(env), slow]), as_of: new Date(now).toISOString() };
    await cache?.put(CACHE_KEY, new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${USER_TOTAL_TTL_MS / 1000}` } })).catch(() => {});
    return v;
  } finally {
    clearTimeout(timer);
  }
}

export async function userTotal(env: Env, now = Date.now()): Promise<UserTotal> {
  for (;;) {
    if (fresh(memo, now)) return memo;
    if (now - failedAt >= 0 && now - failedAt < USER_TOTAL_RETRY_MS) throw unavailable();
    if (Date.now() - loadingAt >= USER_TOTAL_TIMEOUT_MS + 500) break; // ไม่มีใครนับอยู่ หรือคนที่นับหายไปแล้ว
    await new Promise((ok) => setTimeout(ok, 25));
  }
  loadingAt = Date.now();
  try {
    return (memo = await load(env, now));
  } catch (e) {
    failedAt = now;
    console.error("user-total", e instanceof Error ? e.message : String(e));
    throw unavailable();
  } finally {
    loadingAt = -Infinity;
  }
}
