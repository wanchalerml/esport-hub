import type { Env } from "./env";

/** บริบทของทุกคำขอ: services/authz รับ ctx นี้เท่านั้น */
export interface Ctx {
  env: Env;
  db: D1Database;
  /** null = ยังไม่ล็อกอิน (anon) */
  userId: string | null;
  now: () => number;
  /** IP ผู้ใช้ (CF-Connecting-IP) — ใช้กับเพดานสมัครต่อ IP เท่านั้น · ไม่มี = งานเบื้องหลัง/test */
  ip?: string | null;
}

export function makeCtx(env: Env, userId: string | null, ip: string | null = null): Ctx {
  return { env, db: env.DB, userId, now: () => Date.now(), ip };
}
