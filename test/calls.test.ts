/** #esport-p2: โทร 1:1 (signaling), TURN, ห้องเสียงกลุ่ม 8 จอ, เพดานข้อมูล, สิทธิ์ teen/pending/บล็อก/ถอนยินยอม */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { GB } from "../src/server/calls/config";
import { addMediaBytes, checkMediaAlerts, mediaUsage } from "../src/server/calls/meter";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { blockUser } from "../src/server/services/blocks";
import { CONSENT_WINDOW_MS, requestParentConsent } from "../src/server/services/consent";
import { startDm } from "../src/server/services/dm";
import { updateMyProfile } from "../src/server/services/profiles";
import * as S from "../src/server/services/servers";
import { utcDay } from "../src/server/usage";
import type { ServerMsg } from "../src/realtime/protocol";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const RT: Env = { ...env, REALTIME_APP_ID: "app1", REALTIME_APP_SECRET: "secret" };

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}

class Client {
  msgs: ServerMsg[] = [];
  closed: number | null = null;
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
    ws.addEventListener("close", (e) => (this.closed = e.code));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async waitFor<T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 5000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const hit = this.msgs.find((m) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>));
      if (hit) return hit as Extract<ServerMsg, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timeout waiting for ${t}`);
  }
}

async function connect(uid: string, room: string) {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`ws ${res.status}`);
  const c = new Client(res.webSocket);
  await c.waitFor("hello");
  return c;
}

/** เพื่อนกัน (ผู้เยาว์/ไม่รู้อายุ DM ได้เฉพาะเพื่อน แม้อยู่เซิร์ฟเวอร์เดียวกัน · #chat-pr-sweep-review) */
async function befriend(x: string, y: string) {
  const [lo, hi] = x < y ? [x, y] : [y, x];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
}
async function unfriend(x: string, y: string) {
  await env.DB.prepare("DELETE FROM friendships WHERE (user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?)").bind(x, y, y, x).run();
}

/** สองคนในเซิร์ฟเวอร์เดียวกัน + เพื่อนกัน + ห้อง DM */
async function pair(opts: { bBirth?: string; bZone?: string } = {}) {
  const a = await mkUser();
  const b = await mkUser({ birth: opts.bBirth, zone: opts.bZone });
  const server = await S.createServer(ctxOf(a), { name: "Call srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  await befriend(a, b);
  const dm = await startDm(ctxOf(a), b);
  return { a, b, server, room: `dm:${dm}` };
}

/** ตั้ง TURN ให้ DO ของห้องนี้ (env ของ test ไม่มี TURN) — ใช้กับสายที่มีผู้เยาว์ */
async function withTurn(room: string, turn = true) {
  const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
  await runInDurableObject(stub, (inst) => {
    const o = inst as unknown as { env: Env };
    o.env = turn ? { ...o.env, TURN_KEY_ID: "k1", TURN_KEY_API_TOKEN: "t1" } : { ...o.env, TURN_KEY_ID: undefined, TURN_KEY_API_TOKEN: undefined };
  });
}

let sfuCalls: { url: string; body: unknown }[] = [];
beforeEach(() => {
  sfuCalls = [];
  let n = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://rtc.live.cloudflare.com/v1/apps/")) {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sfuCalls.push({ url, body });
      if (url.endsWith("/sessions/new")) return Response.json({ sessionId: `sess-${++n}-${crypto.randomUUID().slice(0, 6)}` });
      if (url.endsWith("/tracks/new")) {
        const b = body as { sessionDescription?: unknown; tracks: { mid?: string; trackName: string }[] };
        return Response.json({
          sessionDescription: b.sessionDescription ? { type: "answer", sdp: "v=0 answer" } : { type: "offer", sdp: "v=0 offer" },
          requiresImmediateRenegotiation: !b.sessionDescription,
          tracks: b.tracks.map((t, i) => ({ ...t, mid: t.mid ?? String(i) })),
        });
      }
      return Response.json({});
    }
    if (url.startsWith("https://rtc.live.cloudflare.com/v1/turn/keys/")) {
      return Response.json({ iceServers: { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], username: "u", credential: "c" } });
    }
    return new Response("unexpected", { status: 500 });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("โทร 1:1 (DM) — signaling ผ่าน WebSocket เดิม", () => {
  it("ต่อสาย: invite → accept → แลก SDP/ICE เฉพาะสองฝั่ง → hangup", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "c1", video: true });
    expect(await cb.waitFor("call", (m) => m.action === "invite")).toMatchObject({ from: a, video: true });
    cb.send({ t: "call", action: "accept", callId: "c1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    ca.send({ t: "call", action: "signal", callId: "c1", data: { sdp: { type: "offer", sdp: "v=0 x" } } });
    const sig = (await cb.waitFor("call", (m) => m.action === "signal")) as { data: { sdp?: { type: string } } };
    expect(sig.data.sdp?.type).toBe("offer");
    cb.send({ t: "call", action: "signal", callId: "c1", data: { candidate: { candidate: "candidate:1 1 udp 1 1.2.3.4 9 typ host" } } });
    await ca.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.candidate);
    expect(ca.msgs.some((m) => m.t === "call" && m.action === "signal" && "data" in m && !!m.data.sdp)).toBe(false); // ไม่สะท้อนกลับ
    // #esport-video-pip-bug: สัญญาณปิด/เปิดกล้องส่งต่อได้ · ค่าแปลก ๆ ถูกทิ้ง
    ca.send({ t: "call", action: "signal", callId: "c1", data: { cam: "off" } });
    expect(((await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.cam)) as { data: { cam?: string } }).data.cam).toBe("off");
    const before = cb.msgs.length;
    ca.send({ t: "call", action: "signal", callId: "c1", data: { cam: "hack" as "on" } });
    ca.send({ t: "call", action: "signal", callId: "c1", data: { cam: "on" } });
    const on = (await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && m.data.cam === "on")) as unknown as { data: Record<string, unknown> };
    expect(on.data).toEqual({ cam: "on" });
    expect(cb.msgs.slice(before).filter((m) => m.t === "call" && m.action === "signal").length).toBe(1);
    cb.send({ t: "call", action: "hangup", callId: "c1" });
    await ca.waitFor("call", (m) => m.action === "hangup");
    ca.send({ t: "call", action: "signal", callId: "c1", data: {} });
    expect((await ca.waitFor("error")).code).toBe("no_call");
    ca.ws.close();
    cb.ws.close();
  });

  it("ปลายสายไม่ได้เปิดห้อง → สายยังเรียก (ringing here=false) · เปิดห้องตามมา = เด้งหน้ารับสาย · สายซ้อน → call_busy", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "x1", video: false });
    expect(await ca.waitFor("call", (m) => m.action === "ringing")).toMatchObject({ here: false, push: false });
    // หน้าอื่นในแอปเห็นสายเข้า
    const inc = (await (await SELF.fetch(`${ORIGIN}/api/calls/incoming`, { headers: await headers(b) })).json()) as { calls: { room: string; call_id: string }[] };
    expect(inc.calls).toEqual([expect.objectContaining({ room, call_id: "x1" })]);
    // คนอื่นไม่เห็น
    expect(((await (await SELF.fetch(`${ORIGIN}/api/calls/incoming`, { headers: await headers(a) })).json()) as { calls: unknown[] }).calls).toEqual([]);
    const cb = await connect(b, room);
    expect(cb.msgs.find((m) => m.t === "call" && m.action === "invite")).toMatchObject({ callId: "x1", from: a });
    await ca.waitFor("call", (m) => m.action === "ringing" && "here" in m && m.here);
    cb.send({ t: "call", action: "invite", callId: "x3", video: false });
    expect((await cb.waitFor("error")).code).toBe("call_busy");
    cb.send({ t: "call", action: "accept", callId: "x1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    expect(((await (await SELF.fetch(`${ORIGIN}/api/calls/incoming`, { headers: await headers(b) })).json()) as { calls: unknown[] }).calls).toEqual([]);
    ca.ws.close();
    cb.ws.close();
  });

  it("ไม่มีผู้รับ/ปฏิเสธ = การ์ดสายที่ไม่ได้รับในแชททั้งสองฝั่ง", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "m1", video: true });
    await ca.waitFor("call", (m) => m.action === "ringing");
    ca.send({ t: "call", action: "hangup", callId: "m1", reason: "no_answer" });
    const card = await ca.waitFor("message", (m) => !!m.message.call);
    expect(card.message).toMatchObject({ author_id: a, content: null, call: { status: "no_answer", video: true } });
    const cb = await connect(b, room);
    expect(cb.msgs.find((m) => m.t === "hello")).toMatchObject({ history: expect.arrayContaining([expect.objectContaining({ call: { status: "no_answer", video: true } })]) });
    expect(cb.msgs.some((m) => m.t === "call" && m.action === "invite")).toBe(false); // สายจบแล้ว ไม่เด้ง
    ca.send({ t: "call", action: "invite", callId: "m2", video: false });
    await cb.waitFor("call", (m) => m.action === "invite" && m.callId === "m2");
    cb.send({ t: "call", action: "decline", callId: "m2" });
    expect((await ca.waitFor("message", (m) => m.message.call?.status === "declined")).message.call).toEqual({ status: "declined", video: false });
    ca.ws.close();
    cb.ws.close();
  });

  it("แอปพักหลัง (socket ไม่ ping เกิน 75 วิ) = ไม่นับออนไลน์ · สายไม่ส่งไป socket ที่ตายแล้ว", async () => {
    const { a, b, room } = await pair();
    const cb = await connect(b, room);
    const ca = await connect(a, room);
    expect(ca.msgs.find((m) => m.t === "hello")).toMatchObject({ online: expect.arrayContaining([a, b]) });
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    await runInDurableObject(stub, (_inst, state) => {
      for (const ws of state.getWebSockets(b)) ws.serializeAttachment({ ...(ws.deserializeAttachment() as object), at: Date.now() - 200_000 });
    });
    ca.send({ t: "call", action: "invite", callId: "s1", video: false });
    expect(await ca.waitFor("call", (m) => m.action === "ringing")).toMatchObject({ here: false });
    await new Promise((r) => setTimeout(r, 100));
    expect(cb.msgs.some((m) => m.t === "call" && m.action === "invite")).toBe(false);
    // ส่งข้อความ/ping แล้วกลับมามีชีวิต
    cb.send({ t: "typing" });
    await new Promise((r) => setTimeout(r, 50));
    const c2 = await connect(a, room);
    expect(c2.msgs.find((m) => m.t === "hello")).toMatchObject({ online: expect.arrayContaining([b]) });
    ca.send({ t: "call", action: "hangup", callId: "s1" });
    ca.ws.close();
    cb.ws.close();
    c2.ws.close();
  });

  it("ping ตอบอัตโนมัติ (ไม่ปลุก DO) · เห็นล่าสุดเคารพการปิดแสดงออนไลน์", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    ca.send({ t: "ping" });
    await ca.waitFor("pong");
    const { lastSeenOf } = await import("../src/server/services/presence");
    expect(await lastSeenOf(env.DB, a)).toBeGreaterThan(Date.now() - 60_000);
    expect(await lastSeenOf(env.DB, b)).toBeNull(); // ยังไม่เคยเปิดแชท
    await env.DB.prepare("UPDATE profiles SET show_online = 0 WHERE id = ?").bind(a).run();
    expect(await lastSeenOf(env.DB, a)).toBeNull();
    ca.ws.close();
  });

  it("ICE: ตั้ง TURN แล้ว → STUN + TURN ของ Cloudflare (credential อายุสั้น) · ไม่ตั้ง → STUN อย่างเดียว", async () => {
    const { a, room } = await pair();
    const turnEnv: Env = { ...env, TURN_KEY_ID: "k1", TURN_KEY_API_TOKEN: "t1" };
    const r = await handleApi(new Request(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(room)}`, { headers: await headers(a) }), turnEnv);
    const body = (await r!.json()) as { iceServers: { urls: string | string[] }[]; turn: boolean };
    expect(body.turn).toBe(true);
    expect(JSON.stringify(body.iceServers)).toContain("turn:turn.cloudflare.com");
    expect(JSON.stringify(body.iceServers)).toContain("stun:stun.cloudflare.com");
    const plain = (await (await SELF.fetch(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(room)}`, { headers: await headers(a) })).json()) as { turn: boolean };
    expect(plain.turn).toBe(false);
    expect((await SELF.fetch(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(room)}`, { headers: await headers(await mkUser()) })).status).toBe(403);
  });
});

describe("สิทธิ์โทร = สิทธิ์ DM (teen-by-default)", () => {
  it("วัยรุ่น: คนแปลกหน้า (ไม่อยู่เซิร์ฟเวอร์เดียวกันแล้ว) โทรหาไม่ได้ แม้มีห้อง DM เดิม", async () => {
    const { a, b, server, room } = await pair({ bBirth: birthForAge(15), bZone: "vn" });
    await S.kickMember(ctxOf(a), server, b); // b ไม่อยู่เซิร์ฟเวอร์เดียวกับ a แล้ว
    await unfriend(a, b); // และไม่ใช่เพื่อนแล้ว = คนแปลกหน้า
    await updateMyProfile(ctxOf(a), { allow_stranger_dm: true });
    const ca = await connect(a, room);
    await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "t1", video: true });
    expect((await ca.waitFor("error")).code).toBe("call_not_allowed");
  });

  it("บล็อกแล้วโทรไม่ได้ · บล็อกระหว่างสาย = ตัดสาย", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "b1", video: false });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "b1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await blockUser(ctxOf(b), a);
    expect(((await cb.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("revoked");
    const ca2 = await connect(a, room);
    ca2.send({ t: "call", action: "invite", callId: "b2", video: false });
    expect((await ca2.waitFor("error")).code).toBe("call_not_allowed");
  });

  it("บัญชีรอผู้ปกครองยินยอมเปิดห้องโทร/ขอ ICE ไม่ได้", async () => {
    const { b, room } = await pair({ bBirth: birthForAge(16), bZone: "vn" });
    await updateMyProfile(ctxOf(b), { country_zone: "th" }); // ย้ายเข้าไทย → pending
    expect((await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}`, { headers: { ...(await headers(b)), Upgrade: "websocket" } })).status).toBe(403);
    expect((await SELF.fetch(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(room)}`, { headers: await headers(b) })).status).toBe(403);
  });

  it("ผู้ปกครองถอนความยินยอมระหว่างสาย → ตัดสายทันที", async () => {
    const { a, b, room } = await pair({ bBirth: birthForAge(17), bZone: "vn" });
    await updateMyProfile(ctxOf(b), { country_zone: "th" });
    const { devLink } = await requestParentConsent(ctxOf(b), "mom-call@x.test", ORIGIN);
    const grant = await SELF.fetch(`${ORIGIN}/api/consent/parent`, {
      method: "POST",
      headers: { Origin: ORIGIN },
      body: JSON.stringify({ token: new URL(devLink!).searchParams.get("token"), decision: "grant", version: (await import("../src/consent/texts")).CURRENT_CONSENT_VERSION, locale: "th" }),
    });
    const { devWithdrawLink } = (await grant.json()) as { devWithdrawLink: string };
    await withTurn(room); // สายที่มีผู้เยาว์ต้องมี TURN
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "w1", video: true });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "w1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await SELF.fetch(`${ORIGIN}/api/consent/withdraw`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ token: new URL(devWithdrawLink).searchParams.get("token") }) });
    expect(((await ca.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("revoked");
    void CONSENT_WINDOW_MS;
  });
});

describe("ห้องเสียง/วิดีโอกลุ่ม (Cloudflare Realtime SFU — mock API)", () => {
  async function voiceSetup(n: number) {
    const owner = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Voice srv", country_zone: "th", is_discoverable: true });
    const room = `channel:${(await S.listChannels(ctxOf(owner), server))[0].id}`;
    const users = [owner];
    for (let i = 1; i < n; i++) {
      const u = await mkUser();
      await S.joinDiscoverableServer(ctxOf(u), server);
      users.push(u);
    }
    return { room, users };
  }
  const post = async (uid: string, path: string, body: unknown, e: Env = RT) =>
    handleApi(new Request(`${ORIGIN}/api/calls/voice/${path}`, { method: "POST", headers: await headers(uid), body: JSON.stringify(body) }), e);

  it("ยังไม่ตั้ง Realtime → 503 realtime_not_configured", async () => {
    const { room, users } = await voiceSetup(1);
    const r = await post(users[0], "join", { room }, env);
    expect(r!.status).toBe(503);
    expect(await r!.json()).toEqual({ error: "realtime_not_configured" });
  });

  it("8 จอวิดีโอได้ · จอที่ 9 ได้เสียงแต่ถูกปฏิเสธวิดีโอ · ดึง track ได้เฉพาะของห้องนี้", async () => {
    const { room, users } = await voiceSetup(9);
    const sessions: string[] = [];
    for (const [i, u] of users.entries()) {
      const j = (await (await post(u, "join", { room }))!.json()) as { sessionId: string };
      sessions.push(j.sessionId);
      const audio = await post(u, "publish", { room, sessionId: j.sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "0", trackName: `${u}:a`, kind: "audio" }] });
      expect(audio!.status).toBe(200);
      const video = await post(u, "publish", { room, sessionId: j.sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "1", trackName: `${u}:v`, kind: "video" }] });
      if (i < 8) expect(video!.status).toBe(200);
      else {
        expect(video!.status).toBe(409);
        expect(await video!.json()).toEqual({ error: "video_slots_full" });
      }
    }
    const state = await env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)).voiceState();
    expect(state.videoTiles).toBe(8);
    expect(state.participants.length).toBe(9);
    expect(state.participants[8].tracks.map((t) => t.kind)).toEqual(["audio"]);
    // ดึง track ของคนในห้อง (simulcast ชั้นเล็ก)
    const pull = await post(users[8], "pull", { room, sessionId: sessions[8], tracks: [{ sessionId: sessions[0], trackName: `${users[0]}:v`, rid: "l" }] });
    expect(pull!.status).toBe(200);
    expect(JSON.stringify(sfuCalls.at(-1)!.body)).toContain('"preferredRid":"l"');
    // ดึง track ปลอม/ห้องอื่นไม่ได้
    expect((await post(users[8], "pull", { room, sessionId: sessions[8], tracks: [{ sessionId: "other", trackName: "x:v" }] }))!.status).toBe(403);
    // ปลอมชื่อ track ของคนอื่นไม่ได้
    expect((await post(users[1], "publish", { room, sessionId: sessions[1], offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "2", trackName: `${users[0]}:s`, kind: "screen" }] }))!.status).toBe(422);
    // คนออก → ช่องว่าง → คนที่ 9 เปิดวิดีโอได้
    await post(users[0], "leave", { room });
    expect((await post(users[8], "publish", { room, sessionId: sessions[8], offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "1", trackName: `${users[8]}:v`, kind: "video" }] }))!.status).toBe(200);
  });

  it("คนนอกเซิร์ฟเวอร์ / ห้อง DM เข้าห้องเสียงไม่ได้ · session ของคนอื่นใช้ไม่ได้", async () => {
    const { room, users } = await voiceSetup(2);
    expect((await post(await mkUser(), "join", { room }))!.status).toBe(403);
    const j = (await (await post(users[0], "join", { room }))!.json()) as { sessionId: string };
    expect((await post(users[1], "publish", { room, sessionId: j.sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "0", trackName: `${users[1]}:a`, kind: "audio" }] }))!.status).toBe(409);
  });
});

describe("มิเตอร์ข้อมูล + เพดานรายวัน", () => {
  it("ไม่ได้อยู่ในสาย → รายงานไบต์ไม่ถูกนับ · อยู่ในสาย → นับได้ไม่เกินบิตเรตสูงสุด × เวลา (ปลอมเลขใหญ่ไม่ได้)", async () => {
    const { a, b, room } = await pair();
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    const ca = await connect(a, room);
    ca.send({ t: "media_stats", kind: "turn", bytes: 3_000_000 });
    await new Promise((r) => setTimeout(r, 100));
    expect((await stub.pendingStats()).turn).toBe(0);
    const cb = await connect(b, room);
    // เวลาที่ DO นับ = นาฬิกาจริงระหว่างข้อความ → ขอบบนคิดจากเวลาที่วัดได้จริง (runner ช้าไม่ทำให้ flake)
    const tCall = Date.now(); // สายเริ่มหลังจุดนี้เสมอ
    ca.send({ t: "call", action: "invite", callId: "m1", video: true });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "m1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    const rate = (640_000 * 1.25) / 8; // ไบต์/วินาที เสียง+วิดีโอ 1 สตรีม
    await new Promise((r) => setTimeout(r, 400));
    const tSend1 = Date.now(); // DO รับรายงานแรกหลังจุดนี้
    ca.send({ t: "media_stats", kind: "turn", bytes: 99 * GB }); // ปลอม 99 GB
    await new Promise((r) => setTimeout(r, 100));
    const got = (await stub.pendingStats()).turn;
    expect(got).toBeGreaterThan(0);
    expect(got).toBeLessThanOrEqual(rate * ((Date.now() - tCall) / 1000));
    expect(got).toBeLessThan(GB / 1000); // ห่างจาก 99 GB มาก
    // ส่งซ้ำทันที: ช่วงเวลาเดิมถูกนับไปแล้ว ได้แค่ส่วนที่เวลาเดินเพิ่มจริง
    ca.send({ t: "media_stats", kind: "turn", bytes: 99 * GB });
    await new Promise((r) => setTimeout(r, 50));
    const got2 = (await stub.pendingStats()).turn;
    expect(got2 - got).toBeLessThanOrEqual(rate * ((Date.now() - tSend1) / 1000));
    const before = await mediaUsage(env);
    await runDurableObjectAlarm(stub);
    const after = await mediaUsage(env);
    expect(after.turn - before.turn).toBeLessThan(GB / 1000);
    cb.send({ t: "call", action: "hangup", callId: "m1" });
  });

  it("มี CF_ANALYTICS_TOKEN → ตัดวิดีโอตามยอด Cloudflare (ยอด client สูงแค่เตือน)", async () => {
    const { enforcementBytes } = await import("../src/server/calls/meter");
    const d = { day: "x", sfu: 150 * GB, turn: 0, p2p: 0, billable: 150 * GB, estimated: 150 * GB, cloudflare: 10 * GB };
    expect(enforcementBytes({ CF_ANALYTICS_TOKEN: "t", CF_ACCOUNT_ID: "a" }, d)).toBe(10 * GB);
    expect(enforcementBytes({}, d)).toBe(150 * GB);
    expect(enforcementBytes({ CF_ANALYTICS_TOKEN: "t", CF_ACCOUNT_ID: "a" }, { ...d, cloudflare: null })).toBe(0);
  });

  it("≥ 80% → แจ้งเตือนแอดมินครั้งเดียว · ≥ 90% ปิดแชร์จอ · ≥ 100% → ปิดวิดีโอกลุ่มใหม่ (เสียงยังได้)", async () => {
    const { isScreenCapped, isVideoCapped } = await import("../src/server/calls/meter");
    const day = utcDay();
    const cur = await mediaUsage(env);
    await addMediaBytes(env.DB, day, "sfu_est", Math.max(0, 85 * GB - cur.billable));
    const admin = await mkUser({ admin: true });
    expect((await checkMediaAlerts(ctxOf(admin))).raised).toEqual([80]);
    expect((await checkMediaAlerts(ctxOf(admin))).raised).toEqual([]);
    await addMediaBytes(env.DB, day, "sfu_est", 6 * GB); // 91% → แชร์จอปิด วิดีโอยังได้
    expect(await isScreenCapped(env)).toBe(true);
    expect(await isVideoCapped(env)).toBe(false);
    await addMediaBytes(env.DB, day, "sfu_est", 14 * GB);
    expect((await checkMediaAlerts(ctxOf(admin))).raised).toEqual([100]);

    const owner = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Cap srv", country_zone: "th" });
    const room = `channel:${(await S.listChannels(ctxOf(owner), server))[0].id}`;
    const h = await headers(owner);
    const post = (path: string, body: unknown) => handleApi(new Request(`${ORIGIN}/api/calls/voice/${path}`, { method: "POST", headers: h, body: JSON.stringify(body) }), RT);
    const { sessionId } = (await (await post("join", { room }))!.json()) as { sessionId: string };
    const audio = await post("publish", { room, sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "0", trackName: `${owner}:a`, kind: "audio" }] });
    expect(audio!.status).toBe(200);
    const video = await post("publish", { room, sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "1", trackName: `${owner}:v`, kind: "video" }] });
    expect(video!.status).toBe(409);
    expect(await video!.json()).toEqual({ error: "video_capped" });
    // #esport-screenshare: แชร์จอปิดก่อนวิดีโอ (ที่ 90% ก็ปิดแล้ว · ตอนนี้ 105%)
    const scr = await post("publish", { room, sessionId, offer: { type: "offer", sdp: "v=0" }, tracks: [{ mid: "2", trackName: `${owner}:s`, kind: "screen" }] });
    expect(scr!.status).toBe(409);
    expect(await scr!.json()).toEqual({ error: "screen_capped" });
    const cfg = (await (await handleApi(new Request(`${ORIGIN}/api/calls/config`, { headers: h }), RT))!.json()) as { screenCapped: boolean };
    expect(cfg.screenCapped).toBe(true);

    const rep = (await (await handleApi(new Request(`${ORIGIN}/api/admin/media`, { headers: await headers(admin) }), RT))!.json()) as {
      videoCapped: boolean;
      alerts: { level: number }[];
    };
    expect(rep.videoCapped).toBe(true);
    expect(rep.alerts.map((x) => x.level)).toEqual([80, 100]);
    // รอบวันถัดไป (UTC) → เปิดได้อีก
    const tomorrow = makeCtx(env, owner);
    tomorrow.now = () => Date.now() + 24 * 3600_000;
    expect((await mediaUsage(env, tomorrow.now())).billable).toBe(0);
  });
});

describe("#esport-teen-relay: สายที่มีผู้เยาว์ผ่าน TURN เท่านั้น", () => {
  const SDP = [
    "v=0",
    "o=- 1 2 IN IP4 192.168.1.20",
    "s=-",
    "a=group:BUNDLE 0 1",
    "m=audio 50000 UDP/TLS/RTP/SAVPF 111",
    "c=IN IP4 203.0.113.9",
    "a=rtcp:9 IN IP4 203.0.113.9",
    "a=mid:0",
    "a=candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host generation 0",
    "a=candidate:2 1 udp 1686052607 203.0.113.9 50000 typ srflx raddr 192.168.1.20 rport 50000",
    "a=candidate:3 1 udp 41885439 198.51.100.7 3478 typ relay raddr 203.0.113.9 rport 50000",
    "m=video 50000 UDP/TLS/RTP/SAVPF 96",
    "c=IN IP4 203.0.113.9",
    "a=mid:1",
  ].join("\r\n");
  const host = { candidate: "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host generation 0", sdpMid: "0" };
  const srflx = { candidate: "candidate:2 1 udp 1686052607 203.0.113.9 50000 typ srflx raddr 192.168.1.20 rport 50000", sdpMid: "0" };
  const prflx = { candidate: "candidate:4 1 udp 1 203.0.113.10 50001 typ prflx", sdpMid: "0" };
  const relay = { candidate: "candidate:3 1 udp 41885439 198.51.100.7 3478 typ relay raddr 203.0.113.9 rport 50000", sdpMid: "0" };

  async function call(opts: { bBirth?: string; bZone?: string; aBirth?: string; bThaiGranted?: boolean; aNoBirth?: boolean }, video = true) {
    const p = await pair(opts);
    // #arena-no-age-step-ก: ไม่ถามวันเกิดแล้ว → ไม่มีอายุ = ถือเป็นผู้เยาว์ (relay เสมอ)
    if (opts.aNoBirth) await env.DB.prepare("UPDATE profiles SET birth_date = NULL, age_group = 'unknown' WHERE id = ?").bind(p.a).run();
    if (opts.aBirth) await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(opts.aBirth, p.a).run();
    // ไทย < 20 ที่ผู้ปกครองยินยอมแล้ว (ใช้งานได้ แต่ยังนับเป็นผู้เยาว์สำหรับการโทร)
    if (opts.bThaiGranted) await env.DB.prepare("UPDATE profiles SET country_zone = 'th', parental_consent = 'granted' WHERE id = ?").bind(p.b).run();
    await withTurn(p.room);
    const ca = await connect(p.a, p.room);
    const cb = await connect(p.b, p.room);
    ca.send({ t: "call", action: "invite", callId: "r1", video });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "r1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    return { ...p, ca, cb };
  }
  const signals = (c: Client) => c.msgs.filter((m) => m.t === "call" && m.action === "signal") as Extract<ServerMsg, { action: "signal" }>[];

  for (const [name, opts] of [
    ["วัยรุ่น 15 (โซนอื่น) ↔ ผู้ใหญ่", { bBirth: birthForAge(15), bZone: "vn" }],
    ["ไทย 19 (ผู้ปกครองยินยอมแล้ว) ↔ ผู้ใหญ่", { bBirth: birthForAge(19), bZone: "vn", bThaiGranted: true }],
    ["วัยรุ่น ↔ วัยรุ่น", { bBirth: birthForAge(16), bZone: "vn", aBirth: birthForAge(17) }],
    ["ไม่มีวันเกิด (ยืนยันอายุตอนเข้าใช้) ↔ ผู้ใหญ่", { bZone: "vn", aNoBirth: true }],
  ] as const) {
    it(`${name}: แจ้ง relay · DO ทิ้ง candidate host/srflx/prflx · SDP ไม่มี IP จริง`, async () => {
      const { ca, cb } = await call(opts);
      expect(await ca.waitFor("call", (m) => m.action === "limits")).toMatchObject({ relay: true });
      expect(await cb.waitFor("call", (m) => m.action === "limits")).toMatchObject({ relay: true });
      // client ที่ถูกแก้ส่ง host/srflx/prflx มา (ทั้งสองฝั่ง)
      for (const c of [host, srflx, prflx, relay]) ca.send({ t: "call", action: "signal", callId: "r1", data: { candidate: c } });
      for (const c of [host, srflx]) cb.send({ t: "call", action: "signal", callId: "r1", data: { candidate: c } });
      ca.send({ t: "call", action: "signal", callId: "r1", data: { sdp: { type: "offer", sdp: SDP } } });
      await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.sdp);
      await new Promise((r) => setTimeout(r, 100));
      const got = signals(cb);
      expect(got.filter((m) => m.data.candidate).map((m) => m.data.candidate!.candidate)).toEqual([relay.candidate]);
      expect(signals(ca).filter((m) => m.data.candidate)).toHaveLength(0);
      const sdp = got.find((m) => m.data.sdp)!.data.sdp!.sdp;
      expect(sdp).toContain("typ relay");
      expect(sdp).not.toMatch(/typ (host|srflx|prflx)/);
      expect(sdp).not.toContain("203.0.113.9 50000 typ");
      expect(sdp).not.toContain("c=IN IP4 203.0.113.9");
      expect(sdp).toContain("c=IN IP4 0.0.0.0");
    });
  }

  it("ผู้ใหญ่ ↔ ผู้ใหญ่: ต่อตรงได้ (ไม่กรอง candidate)", async () => {
    const { ca, cb } = await call({});
    expect(await ca.waitFor("call", (m) => m.action === "limits")).toMatchObject({ relay: false });
    ca.send({ t: "call", action: "signal", callId: "r1", data: { candidate: host } });
    expect(((await cb.waitFor("call", (m) => m.action === "signal")) as Extract<ServerMsg, { action: "signal" }>).data.candidate?.candidate).toBe(host.candidate);
  });

  it("ICE: ผู้เยาว์ = TURN อย่างเดียว + forceRelay · ไม่มี TURN = 403 relay_unavailable (ไม่ตกกลับ P2P) · ผู้ใหญ่ = STUN ได้", async () => {
    const { a, b, room } = await pair({ bBirth: birthForAge(15), bZone: "vn" });
    const turnEnv: Env = { ...env, TURN_KEY_ID: "k1", TURN_KEY_API_TOKEN: "t1" };
    const get = async (uid: string, e: Env) => handleApi(new Request(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(room)}`, { headers: await headers(uid) }), e);
    for (const uid of [a, b]) {
      const body = (await (await get(uid, turnEnv))!.json()) as { iceServers: { urls: string | string[] }[]; forceRelay: boolean };
      expect(body.forceRelay).toBe(true);
      expect(body.iceServers.every((s) => [s.urls].flat().some((u) => u.startsWith("turn")))).toBe(true);
      expect(JSON.stringify(body.iceServers)).not.toContain("stun.cloudflare.com");
      const r = await get(uid, env);
      expect(r!.status).toBe(403);
      expect(await r!.json()).toMatchObject({ error: "relay_unavailable" });
    }
    const adults = await pair();
    const ok = (await (await handleApi(new Request(`${ORIGIN}/api/calls/ice?room=${encodeURIComponent(adults.room)}`, { headers: await headers(adults.a) }), env))!.json()) as { forceRelay?: boolean };
    expect(ok.forceRelay).toBeFalsy();
  });

  it("ไม่มี TURN: วัยรุ่นโทร 1:1 ไม่ได้ (DO ปฏิเสธ invite) · ผู้ใหญ่โทรได้", async () => {
    const { a, b, room } = await pair({ bBirth: birthForAge(16), bZone: "vn" });
    await withTurn(room, false);
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "n1", video: false });
    expect((await ca.waitFor("error")).code).toBe("relay_unavailable");
    cb.send({ t: "call", action: "invite", callId: "n2", video: false });
    expect((await cb.waitFor("error")).code).toBe("relay_unavailable");
    expect(cb.msgs.some((m) => m.t === "call" && m.action === "invite")).toBe(false);
  });

  it("#esport-call-cam-share: สายเสียงวัยรุ่นเปิดกล้องกลางสาย → อัปเกรดเป็นวิดีโอ (ยัง relay) · ส่งต่อสัญญาณ cam", async () => {
    // ยังไม่ถึงเพดานวันนี้ (เทสต์มิเตอร์ก่อนหน้าเติมยอดไว้ → เก็บแล้วคืน)
    const saved = (await env.DB.prepare("SELECT source, bytes FROM media_usage_daily WHERE day = ?").bind(utcDay()).all<{ source: string; bytes: number }>()).results;
    await env.DB.prepare("DELETE FROM media_usage_daily WHERE day = ?").bind(utcDay()).run();
    const { ca, cb } = await call({ bBirth: birthForAge(15), bZone: "vn" }, false);
    expect(await ca.waitFor("call", (m) => m.action === "limits")).toMatchObject({ relay: true, video: false });
    ca.send({ t: "call", action: "signal", callId: "r1", data: { sdp: { type: "offer", sdp: SDP } } });
    const sdp = ((await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.sdp)) as Extract<ServerMsg, { action: "signal" }>).data.sdp!.sdp;
    expect(sdp).toContain("m=video 50000 ");
    expect(sdp).not.toMatch(/typ (host|srflx)/);
    ca.send({ t: "call", action: "signal", callId: "r1", data: { cam: "off", junk: "x" } as never });
    const cam = (await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.cam)) as Extract<ServerMsg, { action: "signal" }>;
    expect(cam.data).toEqual({ cam: "off" });
    for (const r of saved) await addMediaBytes(env.DB, utcDay(), r.source as "sfu_est", r.bytes);
  });

  it("ถึงเพดานข้อมูลวันนี้: สายวัยรุ่นเหลือเสียง (ปิด m=video) ไม่ตกกลับ P2P", async () => {
    const cur = await mediaUsage(env);
    await addMediaBytes(env.DB, utcDay(), "sfu_est", Math.max(0, 101 * GB - cur.billable));
    const { ca, cb } = await call({ bBirth: birthForAge(15), bZone: "vn" }, true);
    expect(await cb.waitFor("call", (m) => m.action === "invite")).toMatchObject({ video: false });
    expect(await ca.waitFor("call", (m) => m.action === "limits")).toMatchObject({ relay: true, video: false });
    ca.send({ t: "call", action: "signal", callId: "r1", data: { sdp: { type: "offer", sdp: SDP } } });
    const sdp = ((await cb.waitFor("call", (m) => m.action === "signal" && "data" in m && !!m.data.sdp)) as Extract<ServerMsg, { action: "signal" }>).data.sdp!.sdp;
    expect(sdp).toContain("m=video 0 ");
    expect(sdp).toContain("a=group:BUNDLE 0\r\n");
    expect(sdp).not.toMatch(/typ (host|srflx)/);
  });
});
