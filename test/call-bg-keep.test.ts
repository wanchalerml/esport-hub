/** #call-bg-keep (issue #197): socket หลุดระหว่างสายที่รับแล้ว/ห้องเสียง = รอต่อกลับ 30 วิ ก่อนจบ · กดวาง/บล็อก = จบทันที */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import { CALL_GRACE_MS } from "../src/realtime/chat-room";
import type { ServerMsg } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const RT: Env = { ...env, REALTIME_APP_ID: "app1", REALTIME_APP_SECRET: "secret" };

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}

class Client {
  msgs: ServerMsg[] = [];
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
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
  has(pred: (m: ServerMsg) => boolean) {
    return this.msgs.some(pred);
  }
}

/** q = query ที่หน้าใหม่ส่ง (#call-ghost-resume: hold=<callId>|- · v=1|0) · ไม่ใส่ = หน้าเก่าก่อน deploy */
async function connect(uid: string, room: string, q = "") {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}${q}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`ws ${res.status}`);
  const c = new Client(res.webSocket);
  await c.waitFor("hello");
  return c;
}

async function pair() {
  const a = await mkUser();
  const b = await mkUser();
  const server = await S.createServer(ctxOf(a), { name: "Bg srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
  return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
}

const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
const graces = (room: string) =>
  runInDurableObject(stubOf(room), (_i, st) => JSON.parse((st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_grace'").toArray()[0]?.value as string) ?? "{}") as Record<string, number>);
const callOf = (room: string) =>
  runInDurableObject(stubOf(room), (_i, st) => (st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").toArray()[0]?.value as string | undefined) ?? null);
/** ย่นเวลา: ช่วงรอของทุกคนหมดแล้ว แล้วปลุก alarm */
async function expire(room: string) {
  await runInDurableObject(stubOf(room), (_i, st) => {
    const r = st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_grace'").toArray()[0];
    if (!r) return;
    const g = JSON.parse(r.value as string) as Record<string, number>;
    for (const k of Object.keys(g)) g[k] = Date.now() - 1;
    st.storage.sql.exec("UPDATE meta SET value = ? WHERE key = 'call_grace'", JSON.stringify(g));
  });
  await runDurableObjectAlarm(stubOf(room));
}
const until = async (f: () => Promise<boolean>, ms = 3000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("until timeout");
};

async function activeCall() {
  const { a, b, room } = await pair();
  const ca = await connect(a, room);
  const cb = await connect(b, room);
  ca.send({ t: "call", action: "invite", callId: "k1", video: false });
  await cb.waitFor("call", (m) => m.action === "invite");
  cb.send({ t: "call", action: "accept", callId: "k1" });
  await ca.waitFor("call", (m) => m.action === "accept");
  return { a, b, room, ca, cb };
}

beforeEach(() => {
  let n = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://rtc.live.cloudflare.com/v1/apps/")) {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url.endsWith("/sessions/new")) return Response.json({ sessionId: `sess-${++n}-${crypto.randomUUID().slice(0, 6)}` });
      if (url.endsWith("/tracks/new")) return Response.json({ sessionDescription: { type: "answer", sdp: "v=0" }, tracks: (body?.tracks ?? []).map((t: object, i: number) => ({ ...t, mid: String(i) })) });
      return Response.json({});
    }
    return new Response("unexpected", { status: 500 });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("#call-bg-keep: สาย 1:1 ที่รับแล้ว", () => {
  it("รอต่อกลับ = 30 วิ", () => expect(CALL_GRACE_MS).toBe(30_000));

  it("socket หลุด → อีกฝั่งเห็น away (ไม่จบสาย) · ต่อกลับทัน → back + สายเดิมส่งสัญญาณต่อได้", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1000, "background");
    expect(await ca.waitFor("call", (m) => m.action === "away")).toMatchObject({ callId: "k1", from: b });
    expect(Object.keys(await graces(room))).toEqual([b]);
    expect(ca.has((m) => m.t === "call" && m.action === "end")).toBe(false);
    expect(await callOf(room)).toContain('"state":"active"');
    const cb2 = await connect(b, room);
    expect(await ca.waitFor("call", (m) => m.action === "back")).toMatchObject({ callId: "k1", from: b });
    expect(await graces(room)).toEqual({});
    cb2.send({ t: "call", action: "signal", callId: "k1", data: { sdp: { type: "offer", sdp: "v=0 restart" } } });
    await ca.waitFor("call", (m) => m.action === "signal");
    // alarm ภายหลัง (เช่น flush) ไม่ตัดสายที่ต่อกลับแล้ว
    await runDurableObjectAlarm(stubOf(room));
    expect(await callOf(room)).toContain('"state":"active"');
    expect(cb2.has((m) => m.t === "call" && m.action === "end")).toBe(false);
  });

  it("หลุดเกิน 30 วิ → จบทั้งสองฝั่ง (reason disconnected) · เปิดกลับมาภายหลัง = ได้ end ของสายนั้น", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1000, "background");
    await ca.waitFor("call", (m) => m.action === "away");
    const g = await graces(room);
    expect(g[b] - Date.now()).toBeGreaterThan(CALL_GRACE_MS - 5_000);
    // alarm ตั้งไว้ไม่เกินเวลารอ
    const alarmAt = await runInDurableObject(stubOf(room), (_i, st) => st.storage.getAlarm());
    expect(alarmAt).not.toBeNull();
    expect(alarmAt!).toBeLessThanOrEqual(g[b]);
    await expire(room);
    expect(((await ca.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("disconnected");
    expect(await callOf(room)).toBeNull();
    const cb2 = await connect(b, room);
    expect(await cb2.waitFor("call", (m) => m.action === "end")).toMatchObject({ callId: "k1" });
  });

  it("กดวางขณะอีกฝั่งหลุด = จบทันที (ไม่รอ) · ต่อกลับ = ได้ end · ไม่มีช่วงรอค้าง", async () => {
    const { room, ca, cb, b } = await activeCall();
    cb.ws.close(1000, "background");
    await ca.waitFor("call", (m) => m.action === "away");
    ca.send({ t: "call", action: "hangup", callId: "k1" });
    await until(async () => (await callOf(room)) === null);
    expect(await graces(room)).toEqual({});
    const cb2 = await connect(b, room);
    expect(await cb2.waitFor("call", (m) => m.action === "end")).toMatchObject({ callId: "k1" });
  });

  it("ถูกบล็อกระหว่างที่อีกฝั่งหลุด = จบทันที (revoked)", async () => {
    const { a, b, room, ca, cb } = await activeCall();
    ca.ws.close(1000, "background");
    await cb.waitFor("call", (m) => m.action === "away");
    await blockUser(ctxOf(b), a);
    expect(((await cb.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("revoked");
    expect(await callOf(room)).toBeNull();
  });

  it("กติกาเดิม: ยังเรียกอยู่ คนโทรหลุด = จบทันที · คนรับหลุด = เรียกต่อ (ไม่เข้าช่วงรอ)", async () => {
    const { a, b, room } = await pair();
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "r1", video: false });
    await cb.waitFor("call", (m) => m.action === "invite");
    cb.ws.close(1000, "background");
    await new Promise((r) => setTimeout(r, 200));
    expect(await callOf(room)).toContain('"state":"ringing"');
    expect(await graces(room)).toEqual({});
    ca.ws.close(1000, "background");
    await until(async () => (await callOf(room)) === null);
    expect(await graces(room)).toEqual({});
  });
});

describe("#call-bg-keep: ห้องเสียงกลุ่ม", () => {
  it("socket หลุด = ยังอยู่ในห้อง (away) · ต่อกลับทัน = อยู่ต่อ · หลุดเกิน 30 วิ = ออกจากห้อง", async () => {
    const owner = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Voice bg", country_zone: "th", is_discoverable: true });
    const room = `channel:${(await S.listChannels(ctxOf(owner), server))[0].id}`;
    const other = await mkUser();
    await S.joinDiscoverableServer(ctxOf(other), server);
    const post = async (uid: string, path: string, body: unknown) =>
      handleApi(new Request(`${ORIGIN}/api/calls/voice/${path}`, { method: "POST", headers: await headers(uid), body: JSON.stringify(body) }), RT);
    const co = await connect(owner, room);
    const cx = await connect(other, room);
    expect((await post(owner, "join", { room }))!.status).toBe(200);
    expect((await post(other, "join", { room }))!.status).toBe(200);
    cx.ws.close(1000, "background");
    const st = await co.waitFor("voice", (m) => m.state.participants.some((p) => p.user_id === other && p.away));
    expect(st.state.participants.length).toBe(2);
    const back = co.msgs.length;
    const cx2 = await connect(other, room);
    await until(async () => co.msgs.slice(back).some((m) => m.t === "voice" && m.state.participants.length === 2 && !m.state.participants.some((p) => p.away)));
    expect((await stubOf(room).voiceState()).participants.map((p) => p.user_id).sort()).toEqual([owner, other].sort());
    const seen = co.msgs.length;
    cx2.ws.close(1000, "background");
    // รอข้อความ away รอบใหม่ (หลังปิดครั้งที่ 2) — ไม่นับ away รอบแรกที่ค้างอยู่ใน msgs
    await until(async () => co.msgs.slice(seen).some((m) => m.t === "voice" && m.state.participants.some((p) => p.user_id === other && p.away)));
    expect(Object.keys(await graces(room))).toEqual([other]);
    await expire(room);
    await until(async () => (await stubOf(room).voiceState()).participants.length === 1);
    expect((await stubOf(room).voiceState()).participants[0].user_id).toBe(owner);
  });
});

describe("#call-ghost-resume: แอปถูกฆ่ากลางสายแล้วเปิดใหม่ใน 30 วิ", () => {
  it("หน้าใหม่ไม่ถือสาย (hold=-) → สายเดิมจบทันที อีกฝั่งได้ end · โทรใหม่ไม่ติด call_busy", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1001, "killed"); // ไม่มี hangup / pagehide
    await ca.waitFor("call", (m) => m.action === "away");
    const cb2 = await connect(b, room, "?hold=-&v=0");
    expect(((await ca.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("disconnected");
    expect(ca.has((m) => m.t === "call" && m.action === "back")).toBe(false);
    expect(await callOf(room)).toBeNull();
    expect(await graces(room)).toEqual({});
    cb2.send({ t: "call", action: "invite", callId: "k2", video: false });
    await ca.waitFor("call", (m) => m.action === "invite" && m.callId === "k2");
    expect(cb2.has((m) => m.t === "error")).toBe(false);
  });

  it("หน้าที่ถือสายอยู่ต่อใหม่ (hold=k1) → back สายอยู่", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1001, "net");
    await ca.waitFor("call", (m) => m.action === "away");
    await connect(b, room, "?hold=k1&v=0");
    expect(await ca.waitFor("call", (m) => m.action === "back")).toMatchObject({ callId: "k1", from: b });
    expect(await callOf(room)).toContain('"state":"active"');
  });

  it("หน้าเก่า (ไม่ส่ง hold) ต่อใหม่ = ถือว่ายังถือสาย → back (ไม่ตัดสายข้าม deploy)", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1001, "net");
    await ca.waitFor("call", (m) => m.action === "away");
    await connect(b, room);
    await ca.waitFor("call", (m) => m.action === "back");
    expect(await callOf(room)).toContain('"state":"active"');
  });

  it("เปิดแท็บที่สองระหว่างสาย (แท็บแรกยังต่ออยู่) = สายอยู่ ไม่มี end", async () => {
    const { b, room, ca } = await activeCall();
    const tab2 = await connect(b, room, "?hold=-&v=0");
    await new Promise((r) => setTimeout(r, 200));
    expect(await callOf(room)).toContain('"state":"active"');
    expect(ca.has((m) => m.t === "call" && m.action === "end")).toBe(false);
    expect(tab2.has((m) => m.t === "call" && m.action === "end")).toBe(false);
  });

  it("ห้องเสียง: แอปถูกฆ่าแล้วเปิดห้องใหม่ไม่ได้อยู่ในห้องเสียง (v=0) → ออกจากห้องทันที · v=1 = อยู่ต่อ", async () => {
    const owner = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Voice ghost", country_zone: "th", is_discoverable: true });
    const room = `channel:${(await S.listChannels(ctxOf(owner), server))[0].id}`;
    const other = await mkUser();
    await S.joinDiscoverableServer(ctxOf(other), server);
    const post = async (uid: string, path: string, body: unknown) =>
      handleApi(new Request(`${ORIGIN}/api/calls/voice/${path}`, { method: "POST", headers: await headers(uid), body: JSON.stringify(body) }), RT);
    const co = await connect(owner, room);
    let cx = await connect(other, room, "?hold=-&v=1");
    expect((await post(owner, "join", { room }))!.status).toBe(200);
    expect((await post(other, "join", { room }))!.status).toBe(200);
    // ต่อใหม่จากหน้าเดิมที่ยังอยู่ในห้องเสียง = อยู่ต่อ
    cx.ws.close(1001, "net");
    await until(async () => Object.keys(await graces(room)).length === 1);
    cx = await connect(other, room, "?hold=-&v=1");
    await until(async () => Object.keys(await graces(room)).length === 0);
    expect((await stubOf(room).voiceState()).participants.length).toBe(2);
    // แอปถูกฆ่า → เปิดใหม่ (ยังไม่ได้เข้าห้องเสียง) = ออกทันที
    cx.ws.close(1001, "killed");
    await until(async () => Object.keys(await graces(room)).length === 1);
    await connect(other, room, "?hold=-&v=0");
    await until(async () => (await stubOf(room).voiceState()).participants.length === 1);
    expect((await stubOf(room).voiceState()).participants[0].user_id).toBe(owner);
    expect(await graces(room)).toEqual({});
    expect(co.has((m) => m.t === "error")).toBe(false);
  });
});
