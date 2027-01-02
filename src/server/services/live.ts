/**
 * #live-location (issue #284): แชร์ตำแหน่งสดใน DM 1:1 — ห้อง (ChatRoom) เป็นคนตัดสินสิทธิ์/เวลา และเก็บจุดล่าสุดจุดเดียว
 * ห้ามเขียนพิกัดลง D1 · log · push · ข้อความ error
 */
import { requireRoom, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { first } from "../db";
import { AppError, forbidden, invalid } from "../errors";
import { LIVE_MINUTES, type GeoPoint } from "@/realtime/protocol";

const stubOf = (ctx: Ctx, room: string) => ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));
const ID = /^[0-9a-f-]{36}$/;

/** ห้องโยน Error(code) → ส่งต่อเฉพาะรหัสที่รู้จัก */
function known(e: unknown): never {
  const m = e instanceof Error ? e.message : "";
  if (/^(age_required|live_unavailable|room_forbidden)$/.test(m)) throw forbidden(m);
  if (/^(live_busy|live_ended)$/.test(m)) throw new AppError(m, 409);
  if (/^(invalid_location|invalid_live)$/.test(m)) throw invalid(m);
  if (m === "rate_limited") throw new AppError(m, 429);
  throw e;
}

export async function startLive(ctx: Ctx, room: string, b: { minutes?: unknown; p?: unknown; dest?: unknown; nonce?: unknown }) {
  if (ctx.env.LIVE_LOCATION_ENABLED !== "1") throw forbidden("live_unavailable");
  const a = await requireRoom(ctx, room);
  if (!(LIVE_MINUTES as readonly unknown[]).includes(b?.minutes)) throw invalid("invalid_live");
  if (typeof b.nonce !== "string" || !ID.test(b.nonce)) throw invalid("invalid_nonce");
  return stubOf(ctx, a.room)
    .liveStart(a.room, requireUser(ctx), { minutes: b.minutes as number, p: b.p as GeoPoint, dest: (b.dest ?? null) as { lat: number; lng: number } | null, nonce: b.nonce })
    .catch(known);
}

/** หยุดได้เสมอ แม้ไม่มีสิทธิ์ห้องแล้ว (หยุดได้เฉพาะชุดของตัวเอง) */
export async function stopLive(ctx: Ctx, room: string, id: string) {
  const uid = requireUser(ctx);
  if (!room.startsWith("dm:") || !ID.test(id)) throw invalid("invalid_live");
  await stubOf(ctx, room).liveStop(room, uid, id);
}

export async function arriveLive(ctx: Ctx, room: string, id: string): Promise<{ sent: boolean }> {
  const a = await requireRoom(ctx, room);
  if (!ID.test(id)) throw invalid("invalid_live");
  return { sent: await stubOf(ctx, a.room).liveArrive(a.room, requireUser(ctx), id).catch(known) };
}

/** เลิกเป็นเพื่อน = หยุดแชร์ทั้งสองทางทันที */
export async function stopLiveBetween(ctx: Ctx, a: string, b: string) {
  const t = await first<{ id: string }>(ctx.db, "SELECT id FROM dm_threads WHERE pair_key = ?", [a, b].sort().join(":"));
  if (t && ctx.env.CHAT_ROOM) await stubOf(ctx, `dm:${t.id}`).liveStopAll(`dm:${t.id}`);
}
