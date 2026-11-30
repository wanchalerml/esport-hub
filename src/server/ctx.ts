import type { Env } from "./env";

/** บริบทของทุกคำขอ: services/authz รับ ctx นี้เท่านั้น */
export interface Ctx {
  env: Env;
  db: D1Database;
  /** null = ยังไม่ล็อกอิน (anon) */
  userId: string | null;
  now: () => number;
}

export function makeCtx(env: Env, userId: string | null): Ctx {
  return { env, db: env.DB, userId, now: () => Date.now() };
}
