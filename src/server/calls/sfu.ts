/**
 * ตัวเชื่อม Cloudflare Realtime SFU (ห้องเสียง/วิดีโอกลุ่ม) — เรียกจาก Worker เท่านั้น (secret อยู่ฝั่ง server)
 * API: https://rtc.live.cloudflare.com/v1/apps/<REALTIME_APP_ID>/...
 */
import type { Env } from "../env";
import { AppError } from "../errors";

export interface SessionDescription {
  type: "offer" | "answer";
  sdp: string;
}
export interface TrackObject {
  location?: "local" | "remote";
  mid?: string;
  trackName: string;
  sessionId?: string;
  simulcast?: { preferredRid: string };
  errorCode?: string;
  errorDescription?: string;
}
export interface TracksResponse {
  requiresImmediateRenegotiation?: boolean;
  sessionDescription?: SessionDescription;
  tracks?: TrackObject[];
  errorCode?: string;
  errorDescription?: string;
}

function base(env: Env) {
  if (!env.REALTIME_APP_ID || !env.REALTIME_APP_SECRET) throw new AppError("realtime_not_configured", 503);
  return { url: `https://rtc.live.cloudflare.com/v1/apps/${env.REALTIME_APP_ID}`, auth: `Bearer ${env.REALTIME_APP_SECRET}` };
}

async function call<T>(env: Env, method: string, path: string, body?: unknown): Promise<T> {
  const b = base(env);
  const res = await fetch(`${b.url}${path}`, {
    method,
    headers: { Authorization: b.auth, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { errorCode?: string };
  if (!res.ok || data.errorCode) throw new AppError(`sfu_${data.errorCode ?? res.status}`, 502);
  return data;
}

export const sfu = {
  // dev/E2E เท่านั้น (SFU_MOCK + DEV_EMAIL_ECHO): สร้าง session ปลอม ทดสอบเรียก/เข้าห้องได้โดยไม่มีคีย์ Realtime
  newSession: (env: Env) =>
    env.SFU_MOCK === "1" && env.DEV_EMAIL_ECHO === "1" ? Promise.resolve({ sessionId: `mock-${crypto.randomUUID()}` }) : call<{ sessionId: string }>(env, "POST", "/sessions/new"),
  newTracks: (env: Env, sessionId: string, body: { sessionDescription?: SessionDescription; tracks: TrackObject[] }) =>
    call<TracksResponse>(env, "POST", `/sessions/${encodeURIComponent(sessionId)}/tracks/new`, body),
  renegotiate: (env: Env, sessionId: string, sessionDescription: SessionDescription) =>
    call<TracksResponse>(env, "PUT", `/sessions/${encodeURIComponent(sessionId)}/renegotiate`, { sessionDescription }),
  closeTracks: (env: Env, sessionId: string, mids: string[], sessionDescription?: SessionDescription) =>
    call<TracksResponse>(env, "PUT", `/sessions/${encodeURIComponent(sessionId)}/tracks/close`, {
      tracks: mids.map((mid) => ({ mid })),
      sessionDescription,
      force: !sessionDescription,
    }),
};
