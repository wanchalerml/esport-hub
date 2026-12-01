/** #esport-p2: โทร 1:1 (signaling), TURN, ห้องเสียงกลุ่ม 8 จอ, เพดานข้อมูล, สิทธิ์ teen/pending/บล็อก/ถอนยินยอม */
import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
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
  async waitFor<T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 2000) {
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

/** สองคนในเซิร์ฟเวอร์เดียวกัน + ห้อง DM */
async function pair(opts: { bBirth?: string; bZone?: string } = {}) {
  const a = await mkUser();
  const b = await mkUser({ birth: opts.bBirth, zone: opts.bZone });
  const server = await S.createServer(ctxOf(a), { name: "Call srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const dm = await startDm(ctxOf(a), b);
  return { a, b, server, room: `dm:${dm}` };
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
    cb.send({ t: "call", action: "hangup", callId: "c1" });
    await ca.waitFor("call", (m) => m.action === "hangup");
    ca.send({ t: "call", action: "signal", callId: "c1", data: {} });
    expect((await ca.waitFor("error")).code).toBe("no_call");
    ca.ws.close();
    cb.ws.close();
  });

  it("ปลายสายออฟไลน์ / สายซ้อน → error", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "x1", video: false });
    expect((await ca.waitFor("error")).code).toBe("peer_offline");
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "x2", video: false });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "invite", callId: "x3", video: false });
    expect((await cb.waitFor("error")).code).toBe("call_busy");
    ca.ws.close();
    cb.ws.close();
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
    ca.send({ t: "call", action: "invite", callId: "m1", video: true });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "m1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    const t0 = Date.now();
    await new Promise((r) => setTimeout(r, 400));
    ca.send({ t: "media_stats", kind: "turn", bytes: 99 * GB }); // ปลอม 99 GB
    await new Promise((r) => setTimeout(r, 100));
    const elapsed = (Date.now() - t0 + 200) / 1000;
    const maxBytes = ((640_000 * 1.25) / 8) * elapsed; // เสียง+วิดีโอ 1 สตรีม
    const got = (await stub.pendingStats()).turn;
    expect(got).toBeGreaterThan(0);
    expect(got).toBeLessThanOrEqual(maxBytes);
    // ส่งซ้ำทันที: ช่วงเวลานี้ถูกนับไปแล้ว ได้แค่ส่วนที่เพิ่ม
    ca.send({ t: "media_stats", kind: "turn", bytes: 99 * GB });
    await new Promise((r) => setTimeout(r, 50));
    expect((await stub.pendingStats()).turn).toBeLessThan(got + ((640_000 * 1.25) / 8) * 0.3);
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

  it("≥ 80% → แจ้งเตือนแอดมินครั้งเดียว · ≥ 100% → ปิดวิดีโอกลุ่มใหม่ (เสียงยังได้)", async () => {
    const day = utcDay();
    const cur = await mediaUsage(env);
    await addMediaBytes(env.DB, day, "sfu_est", Math.max(0, 85 * GB - cur.billable));
    const admin = await mkUser({ admin: true });
    expect((await checkMediaAlerts(ctxOf(admin))).raised).toEqual([80]);
    expect((await checkMediaAlerts(ctxOf(admin))).raised).toEqual([]);
    await addMediaBytes(env.DB, day, "sfu_est", 20 * GB);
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
