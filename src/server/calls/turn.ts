/**
 * ICE servers สำหรับโทร 1:1 (P2P ตรง) — STUN ของ Cloudflare เสมอ · TURN เฉพาะเมื่อต่อตรงไม่ได้ (ICE เลือก relay เป็นทางสุดท้าย)
 * TURN credential อายุสั้น สร้างผ่าน Cloudflare Realtime TURN API ด้วย secret TURN_KEY_ID + TURN_KEY_API_TOKEN
 */
import type { Env } from "../env";

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const STUN: IceServer = { urls: "stun:stun.cloudflare.com:3478" };

export async function iceServersFor(env: Env, ttlSeconds = 3600): Promise<{ iceServers: IceServer[]; turn: boolean; forceRelay?: boolean }> {
  // ทดสอบในเครื่องเท่านั้น (coturn) — ห้ามตั้งบน preview/production · forceRelay บังคับผ่าน TURN เพื่อทดสอบเส้นทาง relay
  if (env.DEV_TURN_URL) {
    return {
      iceServers: [{ urls: env.DEV_TURN_URL, username: env.DEV_TURN_USER, credential: env.DEV_TURN_PASS }],
      turn: true,
      forceRelay: env.DEV_TURN_FORCE_RELAY === "1",
    };
  }
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { iceServers: [STUN], turn: false };
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: ttlSeconds }),
    });
    if (!res.ok) return { iceServers: [STUN], turn: false };
    const body = (await res.json()) as { iceServers: IceServer | IceServer[] };
    const list = Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers];
    return { iceServers: [STUN, ...list], turn: true };
  } catch {
    return { iceServers: [STUN], turn: false };
  }
}
