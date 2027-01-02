/**
 * #chat-video-p2p (issue #265): ส่งวิดีโอจากเครื่องถึงเครื่องใน DM 1:1 — ห้อง (ChatRoom) ตัดสินสิทธิ์ · ไฟล์ไม่ผ่านและไม่เก็บบนเซิร์ฟเวอร์
 */
import { requireRoom, requireUser } from "../authz";
import { isVidTurnCapped } from "../calls/meter";
import { iceServersFor } from "../calls/turn";
import type { Ctx } from "../ctx";
import { AppError, forbidden, invalid } from "../errors";
import { audit, requireSuperAdmin } from "../safety/traffic";
import { VID } from "@/realtime/protocol";

const stubOf = (ctx: Ctx, room: string) => ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));
const ID = /^[0-9a-f-]{36}$/;

/** ห้องโยน Error(code) → ส่งต่อเฉพาะรหัสที่รู้จัก */
function known(e: unknown): never {
  const m = e instanceof Error ? e.message : "";
  if (/^(age_required|vid_unavailable|room_forbidden)$/.test(m)) throw forbidden(m);
  if (/^(vid_busy|vid_away|call_busy)$/.test(m)) throw new AppError(m, 409);
  if (m === "vid_limit") throw new AppError(m, 429);
  throw e;
}

export async function offerVideo(ctx: Ctx, room: string, b: { id?: unknown; size?: unknown; type?: unknown }): Promise<{ left: number }> {
  if (ctx.env.CHAT_VIDEO_ENABLED !== "1") throw forbidden("vid_unavailable");
  const a = await requireRoom(ctx, room);
  if (typeof b?.id !== "string" || !ID.test(b.id)) throw invalid("invalid_video");
  if (typeof b.type !== "string" || !VID.TYPES.includes(b.type)) throw invalid("vid_type");
  if (!Number.isSafeInteger(b.size) || (b.size as number) < 1) throw invalid("invalid_video");
  if ((b.size as number) > VID.MAX_BYTES) throw invalid("vid_too_large");
  return stubOf(ctx, a.room).vidOffer(a.room, requireUser(ctx), { id: b.id, size: b.size as number, type: b.type }).catch(known);
}

/** เส้นทางต่อตรง: ให้เฉพาะคู่ที่คนรับกดรับแล้ว · TURN ใกล้เพดานวัน = ไม่ให้ TURN (สายโทรไม่เกี่ยว) */
export async function videoIce(ctx: Ctx, room: string, id: string) {
  const a = await requireRoom(ctx, room);
  if (!ID.test(id) || !(await stubOf(ctx, a.room).vidParty(a.room, requireUser(ctx), id))) throw forbidden("vid_unavailable");
  if (await isVidTurnCapped(ctx.env, ctx.now())) return { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], turn: false };
  const { iceServers, turn, forceRelay } = await iceServersFor(ctx.env, VID.MAX_MS / 1000);
  return { iceServers, turn, ...(forceRelay ? { forceRelay } : {}) };
}

/** เหตุการณ์ส่งวิดีโอของห้อง (ใคร ถึงใคร เวลา ขนาด ผล) — super admin เท่านั้น + บันทึก admin_audit */
export async function exportVideoEvents(ctx: Ctx, room: string) {
  await requireSuperAdmin(ctx);
  if (!/^dm:[0-9a-f-]{36}$/.test(room)) throw invalid("invalid_room");
  const rows = await stubOf(ctx, room).vidEvents(room);
  await audit(ctx, "video_events_export", { room, rows: rows.length });
  return rows;
}
