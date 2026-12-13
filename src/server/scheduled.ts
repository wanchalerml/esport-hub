import { makeCtx } from "./ctx";
import type { Env } from "./env";
import { cleanupExpired } from "./auth/oauth";
import { purgeExpiredConsents } from "./services/consent";
import { checkMediaAlerts, refreshCloudflareMedia } from "./calls/meter";
import { runGamesIngest, type IngestReport } from "./games/ingest";
import { cleanupLfg } from "./services/lfg";
import { cleanupTraffic } from "./safety/traffic";
import { cleanupNonces } from "./services/guild";
import { cleanupSignupIps } from "./safety/signup-cap";
import { cleanupSupport } from "./services/support";
import { cleanupClientErrors } from "./services/client-errors";
import { cleanupAlerts } from "./services/client-error-alert";
import { cleanupReportImages } from "./services/report-problem";
import { cleanupTestCallResults } from "./services/test-call-results";
import { CALL_HEALTH_BUDGET, runCallHealth } from "./services/call-health";

/**
 * cron รายชั่วโมง (wrangler triggers.crons — ตัวเดียว ไม่เพิ่ม trigger)
 * งบ subrequest ภายนอกต่อรอบ (Workers Free ≤ 50): มิเตอร์ Cloudflare 1 + อีเมลเตือนแอดมิน ≤ 6 + ข้อมูลเกม ≤ 33 = ≤ 40
 * (#call-health ใช้ ≤ 7 ในรอบที่ทำงาน → หักจากข้อมูลเกม ยอดรวมไม่เปลี่ยน)
 */
export const GAMES_FETCH_BUDGET = 33;

export async function runScheduled(env: Env): Promise<{ purged: number; games: IngestReport }> {
  const ctx = makeCtx(env, null);
  const purged = await purgeExpiredConsents(ctx);
  await cleanupExpired(ctx);
  await cleanupLfg(ctx);
  // ข้อมูลจราจรเกินกำหนด (ค่าเริ่มต้น 90 วัน) + nonce ลิงก์กิลด์ที่หมดอายุ
  await cleanupTraffic(ctx);
  await cleanupNonces(ctx);
  await cleanupSignupIps(ctx);
  await cleanupSupport(ctx); // แชทแอดมิน AI เกินระยะเก็บ (#esport-ai-admin)
  await cleanupClientErrors(ctx); // #client-error-log: เกิน 30 วัน
  await cleanupAlerts(ctx); // #error-alert
  await cleanupReportImages(ctx); // #report-problem: รูปหน้าจอเกิน 30 วัน
  await cleanupTestCallResults(ctx); // #call-push-fcm: ผลทดสอบสายเข้าเกิน 90 วัน
  // มิเตอร์ข้อมูลโทร: ดึงยอดจริงจาก Cloudflare (ถ้ามี token) แล้วตรวจเพดาน 80%/100%
  await refreshCloudflareMedia(env);
  await checkMediaAlerts(ctx);
  // #call-health: ตรวจผลทดสอบสายเข้ารายวัน/รายสัปดาห์ (หลัง 08:00 เวลาไทย · ≤ CALL_HEALTH_BUDGET) → หักจากงบข้อมูลเกม รวมยังไม่เกิน 40
  const health = await runCallHealth(ctx).catch((e) => (console.warn(`call-health: ${e instanceof Error ? e.message : e}`), { used: CALL_HEALTH_BUDGET }));
  // ข้อมูลเกมภายนอก (Twitch/IGDB/Steam) — ไม่มี key ก็ทำงานต่อได้
  const games = await runGamesIngest(env, { budget: GAMES_FETCH_BUDGET - Math.min(CALL_HEALTH_BUDGET, health.used) });
  console.log(`scheduled: purged ${purged} · games fetches ${games.fetches} twitch=${games.twitch} igdb=${games.igdb} steam=${games.steam}`);
  return { purged, games };
}
