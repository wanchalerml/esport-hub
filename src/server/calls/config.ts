/**
 * ค่าตั้งการโทร (#esport-p2 · Kelvin อนุมัติ ง2 ง3 1 ธ.ค. 2569)
 * - วิดีโอกลุ่มฟรี ≤ 360p, ≤ 8 จอพร้อมกัน (simulcast 2 ชั้น) · แชร์จอกลุ่ม 720p/15fps
 * - 720p กล้อง / แชร์จอ HD = พรีเมียม: flag PREMIUM_VIDEO_ENABLED ปิดไว้ (ยังไม่เปิดขาย ห้ามระบบรับเงิน)
 * - งบ $100/เดือน ≈ 3,000 GB ขาออก (1,000 GB ฟรี + 2,000 GB × $0.05) ≈ 100 GB/วัน
 */
import type { Env } from "../env";

export const MAX_VIDEO_TILES = 8;
export const ALERT_PCT = 80;
export const GB = 1_000_000_000;

export function dailyCapBytes(env: Pick<Env, "MEDIA_DAILY_CAP_GB">): number {
  const n = Number(env.MEDIA_DAILY_CAP_GB ?? "100");
  return (Number.isFinite(n) && n > 0 ? n : 100) * GB;
}
export const MONTHLY_CAP_GB = 3000;

export function premiumVideo(env: Pick<Env, "PREMIUM_VIDEO_ENABLED">): boolean {
  return env.PREMIUM_VIDEO_ENABLED === "1";
}

/** ค่าที่ client ใช้ตั้งกล้อง/แชร์จอ (บังคับฝั่ง client · server จำกัดจำนวนจอและเพดานข้อมูล) */
export function callConfig(env: Env) {
  const premium = premiumVideo(env);
  return {
    premium,
    maxVideoTiles: MAX_VIDEO_TILES,
    camera: premium
      ? { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_500_000 }
      : { width: 640, height: 360, frameRate: 24, maxBitrate: 500_000 },
    // simulcast: ชั้นเต็ม + ชั้นครึ่ง (ผู้ชมจอเล็กดึงชั้นเล็ก ประหยัดข้อมูล)
    simulcastLowBitrate: 150_000,
    screen: premium
      ? { width: 1920, height: 1080, frameRate: 30, maxBitrate: 2_500_000 }
      : { width: 1280, height: 720, frameRate: 15, maxBitrate: 1_200_000 },
    audioMaxBitrate: 32_000,
    sfuConfigured: !!(env.REALTIME_APP_ID && env.REALTIME_APP_SECRET),
    turnConfigured: !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN),
  };
}
export type CallConfig = ReturnType<typeof callConfig>;
