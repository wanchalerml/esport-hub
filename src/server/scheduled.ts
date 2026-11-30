import { makeCtx } from "./ctx";
import type { Env } from "./env";
import { cleanupExpired } from "./auth/oauth";
import { purgeExpiredConsents } from "./services/consent";

/** cron รายวัน (wrangler triggers.crons): ลบบัญชีที่ผู้ปกครองไม่ยินยอมภายใน 14 วัน + เก็บกวาด token หมดอายุ */
export async function runScheduled(env: Env): Promise<void> {
  const ctx = makeCtx(env, null);
  const n = await purgeExpiredConsents(ctx);
  await cleanupExpired(ctx);
  console.log(`scheduled: purged ${n} accounts without parental consent`);
}
