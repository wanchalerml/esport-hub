/** #call-answer-silent (issue #277): กดรับแล้วต้องไม่เงียบ — answering/accepted · ยืดเวลาเรียก · ห้ามฟื้นสายที่จบแล้ว */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import { ANSWER_MS, type ServerMsg } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";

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
const callOf = (room: string) =>
  runInDurableObject(stubOf(room), (_i, st) => (st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").toArray()[0]?.value as string | undefined) ?? null);
const until = async (f: () => Promise<boolean>, ms = 3000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("until timeout");
};
const call = (action: string, callId = "c1", x: object = {}) => ({ t: "call", action, callId, ...x });
const is = (action: string, callId = "c1") => (m: ServerMsg) => m.t === "call" && m.action === action && m.callId === callId;
const settle = () => new Promise((r) => setTimeout(r, 150));
async function ringing() {
  const p = await pair();
  const A = await connect(p.a, p.room, "?hold=-&v=0&cl=1");
  const B = await connect(p.b, p.room, "?hold=-&v=0&cl=1");
  A.send(call("invite", "c1", { video: false }));
  await B.waitFor("call", is("invite"));
  return { ...p, A, B };
}
/** ย้อนเวลาเริ่มเรียก (และเวลากดรับ) */
const age = (room: string, at: number, answering?: number) =>
  runInDurableObject(stubOf(room), (_i, st) => {
    const c = JSON.parse(st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").one().value);
    st.storage.sql.exec("UPDATE meta SET value = ? WHERE key = 'call'", JSON.stringify({ ...c, at: Date.now() - at, ...(answering === undefined ? {} : { answering: Date.now() - answering }) }));
  });

describe("#call-answer-silent", () => {
  it("กดรับ = คนโทรรู้ทันที (ครั้งเดียว) ยังไม่ใช่ accept · SDP ก่อน accept ถูกทิ้ง · accept แล้วคนรับได้ accepted", async () => {
    const { A, B } = await ringing();
    B.send(call("answering"));
    B.send(call("answering"));
    await A.waitFor("call", is("answering"));
    B.send(call("signal", "c1", { data: { sdp: { type: "offer", sdp: "v=0" } } }));
    await settle();
    expect(A.msgs.filter(is("answering"))).toHaveLength(1);
    expect(A.has(is("accept")) || A.has(is("signal"))).toBe(false);
    B.send(call("accept"));
    await B.waitFor("call", is("accepted"));
    await A.waitFor("call", is("accept"));
    B.send(call("signal", "c1", { data: { sdp: { type: "offer", sdp: "v=0" } } }));
    await A.waitFor("call", is("signal"));
  });

  it("คนโทรส่ง answering เอง / callId อื่น = ไม่มีผล", async () => {
    const { A, B, room } = await ringing();
    A.send(call("answering"));
    B.send(call("answering", "zz"));
    await settle();
    expect(A.has(is("answering")) || B.has(is("answering"))).toBe(false);
    expect(JSON.parse((await callOf(room))!).answering).toBeUndefined();
  });

  it("เกิน 45 วิของการเรียก: กดรับไว้แล้ว = ยังรับได้ · ไม่ได้กดรับ = no_call · กดรับแล้วเงียบเกินเพดาน = จบ", async () => {
    const one = await ringing();
    await age(one.room, 60_000, 20_000);
    one.B.send(call("accept"));
    await one.A.waitFor("call", is("accept"));
    const two = await ringing();
    await age(two.room, 60_000);
    two.B.send(call("accept"));
    await two.B.waitFor("error", (m) => m.code === "no_call");
    const three = await ringing();
    await age(three.room, 90_000, ANSWER_MS + 11_000);
    three.B.send(call("accept"));
    await three.B.waitFor("error", (m) => m.code === "no_call");
    expect(three.A.has(is("accept"))).toBe(false);
  });

  it("คนโทรวางพร้อมกับที่กดรับ = ไม่ฟื้นสาย (คนรับได้ no_call หรือ hangup) · ไม่มีสายค้าง", async () => {
    const { A, B, room } = await ringing();
    B.send(call("answering"));
    await A.waitFor("call", is("answering"));
    B.send(call("accept"));
    A.send(call("hangup"));
    await until(async () => (await callOf(room)) === null);
    await settle();
    expect(await callOf(room)).toBeNull();
    expect(B.has(is("hangup")) || B.has((m) => m.t === "error" && m.code === "no_call")).toBe(true);
  });

  it("เน็ตหลุดตอนกดรับ แล้วต่อใหม่ส่ง answering+accept ติดกัน = สายติด", async () => {
    const { A, B, b, room } = await ringing();
    B.ws.close();
    await settle();
    const B2 = await connect(b, room, "?hold=c1&v=0&cl=1");
    B2.send(call("answering"));
    B2.send(call("accept"));
    await B2.waitFor("call", is("accepted"));
    await A.waitFor("call", is("accept"));
    expect(B2.has((m) => m.t === "error")).toBe(false);
  });

  it("accept ซ้ำ (เน็ตช้า) = accepted มาก่อน no_call เสมอ · คนโทรได้ accept ครั้งเดียว สายไม่จบ", async () => {
    const { A, B, room } = await ringing();
    B.send(call("accept"));
    B.send(call("accept"));
    await B.waitFor("error", (m) => m.code === "no_call");
    const at = (f: (m: ServerMsg) => boolean) => B.msgs.findIndex(f);
    expect(at(is("accepted"))).toBeGreaterThanOrEqual(0);
    expect(at(is("accepted"))).toBeLessThan(at((m) => m.t === "error"));
    expect(A.msgs.filter(is("accept"))).toHaveLength(1);
    expect(JSON.parse((await callOf(room))!).state).toBe("active");
  });

  it("ถูกบล็อกหลังเริ่มเรียก: กดรับ = จบสาย ไม่มี answering/accept ถึงคนโทร", async () => {
    const { A, B, a, b, room } = await ringing();
    await env.DB.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").bind(a, b).run();
    B.send(call("answering"));
    await until(async () => (await callOf(room)) === null);
    expect(A.has(is("answering")) || A.has(is("accept"))).toBe(false);
  });
});
