/**
 * โทร (#esport-p2): ICE/TURN สำหรับ 1:1, ห้องเสียง/วิดีโอกลุ่มผ่าน Cloudflare Realtime SFU, มิเตอร์ข้อมูล
 * สิทธิ์: บัญชี active (ไม่รอผู้ปกครอง/ไม่ถูกระงับ) + เข้าห้องได้ · 1:1 = สิทธิ์ DM (teen-by-default/บล็อก) ตรวจซ้ำใน DO ตอนโทร
 */
import { isAppAdmin, requireActive, requireAppAdmin, requireRoom } from "../authz";
import { GB, MONTHLY_CAP_GB, callConfig, dailyCapBytes } from "../calls/config";
import { checkMediaAlerts, enforcementBytes, isScreenCapped, isVideoCapped, mediaAlerts, mediaMonth, mediaUsage } from "../calls/meter";
import { sfu, type SessionDescription, type TrackObject } from "../calls/sfu";
import { callNeedsRelay, relayAvailable } from "../calls/relay";
import { iceServersFor } from "../calls/turn";
import type { Ctx } from "../ctx";
import { first } from "../db";
import { AppError, forbidden, invalid } from "../errors";
import type { VoiceTrack } from "@/realtime/protocol";

const stub = (ctx: Ctx, room: string) => ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));

/** แปลง error จาก DO (ข้าม RPC เป็น Error ธรรมดา) */
const DO_CODES: Record<string, number> = { video_capped: 409, video_slots_full: 409, not_in_voice: 409, voice_channel_only: 422, room_forbidden: 403, room_mismatch: 422 };
async function viaDo<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (m in DO_CODES) throw new AppError(m, DO_CODES[m]);
    throw e;
  }
}

export async function getCallConfig(ctx: Ctx) {
  await requireActive(ctx);
  return { ...callConfig(ctx.env), videoCapped: await isVideoCapped(ctx.env, ctx.now()), screenCapped: await isScreenCapped(ctx.env, ctx.now()) };
}

/** ICE servers: DM 1:1 = STUN + TURN (ถ้าตั้งค่า) · ห้องเสียง = STUN ของ Cloudflare */
export async function callIce(ctx: Ctx, room: string) {
  await requireActive(ctx);
  const a = await requireRoom(ctx, room);
  if (a.kind === "dm") {
    const t = await first<{ is_group: number }>(ctx.db, "SELECT is_group FROM dm_threads WHERE id = ?", a.id);
    if (!t || t.is_group !== 0) throw forbidden("call_not_dm");
    if (!a.canPost) throw forbidden("call_not_allowed");
    // มีผู้เยาว์ในสาย → relay เท่านั้น (ตัด STUN · ไม่มี TURN = โทรไม่ได้ ห้ามตกกลับเป็น P2P)
    const peer = await first<{ user_id: string }>(ctx.db, "SELECT user_id FROM dm_members WHERE thread_id = ? AND user_id <> ?", a.id, ctx.userId);
    const relay = await callNeedsRelay(ctx.db, ctx.userId!, peer?.user_id ?? ctx.userId!, ctx.now());
    if (relay && !relayAvailable(ctx.env)) throw forbidden("relay_unavailable");
    // record = สวิตช์อย่างเดียว (เหมือนกันทุกสาย ไม่บอกอะไรเกี่ยวกับอีกฝั่ง) · สิทธิ์จริงตรวจตอนขอใน DO
    const ice = { ...(await iceServersFor(ctx.env)), ...(ctx.env.CALL_RECORD_ENABLED === "1" ? { record: true } : {}) };
    if (!relay) return ice;
    if (!ice.turn) throw forbidden("relay_unavailable");
    return { ...ice, iceServers: ice.iceServers.filter((s) => [s.urls].flat().some((u) => /^turns?:/.test(u))), forceRelay: true, relay: true };
  }
  return { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], turn: false };
}

async function voiceRoom(ctx: Ctx, room: string) {
  const uid = await requireActive(ctx);
  const a = await requireRoom(ctx, room);
  if (a.kind !== "channel") {
    // แชทกลุ่ม (≤ 10 คน) โทรกลุ่มผ่าน SFU เดิมได้ · DM 1:1 ใช้สายตรง (P2P/TURN)
    const t = await first<{ is_group: number }>(ctx.db, "SELECT is_group FROM dm_threads WHERE id = ?", a.id);
    if (!t || t.is_group !== 1) throw invalid("voice_channel_only");
    if (!a.canPost) throw forbidden("call_not_allowed");
  }
  return { uid, a };
}

async function mySession(ctx: Ctx, room: string, uid: string, sessionId: string) {
  const s = await stub(ctx, room).voiceSession(room, uid);
  if (!s || s !== sessionId) throw new AppError("not_in_voice", 409);
}

export async function voiceJoin(ctx: Ctx, room: string) {
  const { uid, a } = await voiceRoom(ctx, room);
  const { sessionId } = await sfu.newSession(ctx.env);
  const state = await viaDo(stub(ctx, a.room).voiceJoin(a.room, uid, sessionId));
  return { sessionId, state, config: { ...callConfig(ctx.env), videoCapped: await isVideoCapped(ctx.env, ctx.now()) } };
}

export interface PublishInput {
  room: string;
  sessionId: string;
  offer: SessionDescription;
  tracks: { mid: string; trackName: string; kind: VoiceTrack["kind"] }[];
}

/** ส่ง track ขึ้น SFU: จองช่องใน DO ก่อน (≤ 8 จอ / ไม่เกินเพดาน) แล้วค่อยเรียก SFU · SFU ล้ม = คืนช่อง */
export async function voicePublish(ctx: Ctx, input: PublishInput) {
  const { uid, a } = await voiceRoom(ctx, input.room);
  if (!Array.isArray(input.tracks) || input.tracks.length === 0 || input.tracks.length > 4) throw invalid("invalid_tracks");
  for (const t of input.tracks) {
    if (!["audio", "video", "screen"].includes(t.kind) || !t.trackName?.startsWith(`${uid}:`) || t.trackName.length > 100) throw invalid("invalid_tracks");
  }
  await mySession(ctx, a.room, uid, input.sessionId);
  const wantsVideo = input.tracks.some((t) => t.kind !== "audio");
  const capped = wantsVideo ? await isVideoCapped(ctx.env, ctx.now()) : false;
  if (input.tracks.some((t) => t.kind === "screen") && (await isScreenCapped(ctx.env, ctx.now()))) throw new AppError("screen_capped", 409);
  const tracks = input.tracks.map((t) => ({ trackName: t.trackName, kind: t.kind }));
  const state = await viaDo(stub(ctx, a.room).voicePublish(a.room, uid, input.sessionId, tracks, capped));
  try {
    const res = await sfu.newTracks(ctx.env, input.sessionId, {
      sessionDescription: input.offer,
      tracks: input.tracks.map((t): TrackObject => ({ location: "local", mid: t.mid, trackName: t.trackName })),
    });
    if (wantsVideo) await checkMediaAlerts(ctx);
    return { answer: res.sessionDescription, tracks: res.tracks, state };
  } catch (e) {
    await stub(ctx, a.room).voiceUnpublish(a.room, uid, tracks.map((t) => t.trackName));
    throw e;
  }
}

export async function voicePull(ctx: Ctx, input: { room: string; sessionId: string; tracks: { sessionId: string; trackName: string; rid?: string }[] }) {
  const { uid, a } = await voiceRoom(ctx, input.room);
  await mySession(ctx, a.room, uid, input.sessionId);
  if (!Array.isArray(input.tracks) || input.tracks.length === 0 || input.tracks.length > 24) throw invalid("invalid_tracks");
  if (!(await stub(ctx, a.room).voiceTracksExist(a.room, input.tracks))) throw forbidden("track_not_in_room");
  return sfu.newTracks(ctx.env, input.sessionId, {
    tracks: input.tracks.map((t) => ({
      location: "remote",
      sessionId: t.sessionId,
      trackName: t.trackName,
      ...(t.rid === "h" || t.rid === "l" ? { simulcast: { preferredRid: t.rid } } : {}),
    })),
  });
}

export async function voiceRenegotiate(ctx: Ctx, input: { room: string; sessionId: string; answer: SessionDescription }) {
  const { uid, a } = await voiceRoom(ctx, input.room);
  await mySession(ctx, a.room, uid, input.sessionId);
  return sfu.renegotiate(ctx.env, input.sessionId, input.answer);
}

export async function voiceUnpublish(ctx: Ctx, input: { room: string; sessionId: string; mids: string[]; trackNames: string[] }) {
  const { uid, a } = await voiceRoom(ctx, input.room);
  await mySession(ctx, a.room, uid, input.sessionId);
  if (input.mids?.length) await sfu.closeTracks(ctx.env, input.sessionId, input.mids).catch(() => null);
  return stub(ctx, a.room).voiceUnpublish(a.room, uid, input.trackNames ?? []);
}

export async function voiceLeave(ctx: Ctx, room: string) {
  const { uid, a } = await voiceRoom(ctx, room);
  return stub(ctx, a.room).voiceLeave(a.room, uid);
}

/** หน้าแอดมิน: ข้อมูลโทรวันนี้/เดือนนี้ เทียบเพดาน + การแจ้งเตือน */
export async function mediaReport(ctx: Ctx) {
  await requireAppAdmin(ctx);
  const [today, month, alerts] = await Promise.all([mediaUsage(ctx.env, ctx.now()), mediaMonth(ctx.env, ctx.now()), mediaAlerts(ctx.env, ctx.now())]);
  const cap = dailyCapBytes(ctx.env);
  return {
    gb: GB,
    today,
    dailyCapBytes: cap,
    pct: Math.round((today.billable / cap) * 1000) / 10,
    videoCapped: enforcementBytes(ctx.env, today) >= cap,
    enforcement: ctx.env.CF_ANALYTICS_TOKEN && ctx.env.CF_ACCOUNT_ID ? "cloudflare" : "client",
    month,
    monthlyCapGb: MONTHLY_CAP_GB,
    alerts,
    configured: { sfu: !!(ctx.env.REALTIME_APP_ID && ctx.env.REALTIME_APP_SECRET), turn: !!(ctx.env.TURN_KEY_ID && ctx.env.TURN_KEY_API_TOKEN), analytics: !!ctx.env.CF_ANALYTICS_TOKEN },
    isAdmin: await isAppAdmin(ctx.db, ctx.userId),
  };
}
