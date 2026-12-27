/** #call-history (issue #202): สายที่รับแล้วคุยจบ = การ์ดในห้อง 1 ใบ/สาย ทุกทางจบ · ความยาวคิดที่ server · ไม่นับยังไม่อ่าน/ไม่ push · หน้าเก่าไม่เห็น */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { blockUser } from "../src/server/services/blocks";
import { createGroupDm, startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import type { Message, ServerMsg } from "../src/realtime/protocol";
import { callDur } from "../src/lib/call-dur";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}

class Client {
  msgs: ServerMsg[] = [];
  hello: Message[] = [];
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === "hello") this.hello = m.history;
      this.msgs.push(m);
    });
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
  logs() {
    return this.msgs.flatMap((m) => (m.t === "message" && m.message.callLog ? [m.message] : []));
  }
}

/** หน้าใหม่ = cl=1 · ไม่ใส่ = หน้าเก่าก่อน deploy */
async function connect(uid: string, room: string, q = "?cl=1") {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}${q}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`ws ${res.status}`);
  const c = new Client(res.webSocket);
  await c.waitFor("hello");
  return c;
}

async function befriend(a: string, b: string) {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
}

async function pair() {
  const a = await mkUser();
  const b = await mkUser();
  const server = await S.createServer(ctxOf(a), { name: "Log srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  await befriend(a, b);
  return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
}

const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
const sql = <T>(room: string, f: (s: SqlStorage) => T) => runInDurableObject(stubOf(room), (_i, st) => f(st.storage.sql));
/** ย้อนเวลารับสาย sec วินาที (ความยาวสาย = เวลาของ DO) */
const talked = (room: string, sec: number) =>
  sql(room, (s) => {
    const c = JSON.parse(s.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").toArray()[0].value as string);
    s.exec("UPDATE meta SET value = ? WHERE key = 'call'", JSON.stringify({ ...c, at: c.at - sec * 1000 }));
  });
const cards = (room: string) => sql(room, (s) => s.exec<{ call: string; author_id: string }>("SELECT call, author_id FROM messages WHERE call IS NOT NULL").toArray());

async function activeCall(video = false) {
  const p = await pair();
  const ca = await connect(p.a, p.room);
  const cb = await connect(p.b, p.room);
  ca.send({ t: "call", action: "invite", callId: "h1", video });
  await cb.waitFor("call", (m) => m.action === "invite");
  cb.send({ t: "call", action: "accept", callId: "h1" });
  await ca.waitFor("call", (m) => m.action === "accept");
  return { ...p, ca, cb };
}

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("unexpected", { status: 500 }));
});
afterEach(() => vi.restoreAllMocks());

describe("#call-history: สาย 1:1 ที่รับแล้วจบ", () => {
  it("คนโทรวาง → การ์ดทั้งสองฝั่ง (ผู้เขียน = คนโทร · ความยาวจาก server) · โหลดใหม่ยังอยู่ · ไม่ใช่การ์ดสายที่ไม่ได้รับ", async () => {
    const { a, b, room, ca, cb } = await activeCall();
    await talked(room, 332);
    ca.send({ t: "call", action: "hangup", callId: "h1", dur: 99999 }); // ค่าจาก client ไม่ใช้
    for (const c of [ca, cb]) {
      const m = (await c.waitFor("message", (x) => !!x.message.callLog)).message;
      expect(m.author_id).toBe(a);
      expect(m.call).toBeUndefined();
      expect(m.callLog!.video).toBe(false);
      expect(m.callLog!.dur).toBeGreaterThanOrEqual(332);
      expect(m.callLog!.dur).toBeLessThan(340);
    }
    const again = await connect(b, room);
    expect(again.hello.filter((m) => m.callLog)).toHaveLength(1);
    expect(again.hello.some((m) => m.call)).toBe(false);
  });

  it("คนรับวาง (วิดีโอ) → การ์ด video · 1 ใบ", async () => {
    const { room, ca, cb } = await activeCall(true);
    cb.send({ t: "call", action: "hangup", callId: "h1" });
    expect((await ca.waitFor("message", (x) => !!x.message.callLog)).message.callLog).toMatchObject({ video: true });
    await new Promise((r) => setTimeout(r, 100));
    expect(await cards(room)).toHaveLength(1);
  });

  it("วางพร้อมกันสองฝั่ง = การ์ดใบเดียว", async () => {
    const { room, ca, cb } = await activeCall();
    ca.send({ t: "call", action: "hangup", callId: "h1" });
    cb.send({ t: "call", action: "hangup", callId: "h1" });
    await ca.waitFor("message", (x) => !!x.message.callLog);
    await new Promise((r) => setTimeout(r, 150));
    expect(await cards(room)).toHaveLength(1);
    expect(ca.logs()).toHaveLength(1);
    expect(cb.logs()).toHaveLength(1);
  });

  it("หลุดเกิน 30 วิ → การ์ด · ความยาวนับถึงตอนเริ่มหลุด (ไม่รวมช่วงรอ)", async () => {
    const { room, ca, cb } = await activeCall();
    await talked(room, 100);
    cb.ws.close(1000, "background");
    await ca.waitFor("call", (m) => m.action === "away");
    // ย่นเวลา: ช่วงรอหมดตอนนี้ = เริ่มหลุดเมื่อ 30 วิก่อน → คุยจริง ≈ 70 วิ
    await sql(room, (s) => {
      const g = JSON.parse(s.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_grace'").toArray()[0].value as string) as Record<string, number>;
      for (const k of Object.keys(g)) g[k] = Date.now() - 1;
      s.exec("UPDATE meta SET value = ? WHERE key = 'call_grace'", JSON.stringify(g));
    });
    await runDurableObjectAlarm(stubOf(room));
    const m = (await ca.waitFor("message", (x) => !!x.message.callLog)).message;
    expect(m.callLog!.dur).toBeGreaterThanOrEqual(68);
    expect(m.callLog!.dur).toBeLessThanOrEqual(72);
  });

  it("อีกฝั่งวางขณะคู่สายหลุดอยู่ → ความยาวนับถึงตอนเริ่มหลุด", async () => {
    const { room, ca, cb } = await activeCall();
    await talked(room, 100);
    cb.ws.close(1000, "background");
    await ca.waitFor("call", (m) => m.action === "away");
    await sql(room, (s) => {
      const g = JSON.parse(s.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_grace'").toArray()[0].value as string) as Record<string, number>;
      for (const k of Object.keys(g)) g[k] -= 20_000; // หลุดมาแล้ว 20 วิ
      s.exec("UPDATE meta SET value = ? WHERE key = 'call_grace'", JSON.stringify(g));
    });
    ca.send({ t: "call", action: "hangup", callId: "h1" });
    const m = (await ca.waitFor("message", (x) => !!x.message.callLog)).message;
    expect(m.callLog!.dur).toBeGreaterThanOrEqual(78);
    expect(m.callLog!.dur).toBeLessThanOrEqual(82);
  });

  it("แอปถูกฆ่าแล้วเปิดใหม่ (#call-ghost-resume) → การ์ด 1 ใบ", async () => {
    const { b, room, ca, cb } = await activeCall();
    cb.ws.close(1001, "killed");
    await ca.waitFor("call", (m) => m.action === "away");
    const cb2 = await connect(b, room, "?cl=1&hold=-&v=0");
    await ca.waitFor("call", (m) => m.action === "end");
    await ca.waitFor("message", (x) => !!x.message.callLog);
    await cb2.waitFor("message", (x) => !!x.message.callLog);
    expect(await cards(room)).toHaveLength(1);
  });

  it("ถูกบล็อกกลางสาย (ถอนสิทธิ์) → การ์ด", async () => {
    const { a, b, room, ca, cb } = await activeCall();
    ca.ws.close(1000, "background");
    await cb.waitFor("call", (m) => m.action === "away");
    await blockUser(ctxOf(b), a);
    expect(((await cb.waitFor("call", (m) => m.action === "end")) as { reason: string }).reason).toBe("revoked");
    await cb.waitFor("message", (x) => !!x.message.callLog);
    expect(await cards(room)).toHaveLength(1);
  });

  it("ไม่นับยังไม่อ่าน · ไม่ push · ไม่แตะเวลา/ตัวอย่างในรายการแชท", async () => {
    const { b, room, ca } = await activeCall();
    const tid = room.slice(3);
    const before = await env.DB.prepare("SELECT last_message_at, last_preview FROM dm_threads WHERE id = ?").bind(tid).first();
    ca.send({ t: "call", action: "hangup", callId: "h1" });
    await ca.waitFor("message", (x) => !!x.message.callLog);
    await runDurableObjectAlarm(stubOf(room));
    expect(await stubOf(room).unreadCount(room, b, 0)).toBe(0);
    expect(await sql(room, (s) => s.exec("SELECT 1 FROM push_outbox").toArray().length)).toBe(0);
    expect(await sql(room, (s) => s.exec("SELECT 1 FROM meta WHERE key IN ('last_message_at', 'last_preview')").toArray().length)).toBe(0);
    expect(await env.DB.prepare("SELECT last_message_at, last_preview FROM dm_threads WHERE id = ?").bind(tid).first()).toEqual(before);
  });

  it("หน้าเก่า (ไม่บอก cl) ไม่ได้รับการ์ด และประวัติไม่มีการ์ดนี้ · สายไม่ได้รับยังเป็นแบบเดิม", async () => {
    const { a, b, room, ca, cb } = await activeCall();
    const old = await connect(b, room, "");
    ca.send({ t: "call", action: "hangup", callId: "h1" });
    await cb.waitFor("message", (x) => !!x.message.callLog);
    await new Promise((r) => setTimeout(r, 100));
    expect(old.msgs.some((m) => m.t === "message")).toBe(false);
    const old2 = await connect(b, room, "");
    expect(old2.hello).toHaveLength(0);
    old2.send({ t: "history", before: 1e9 });
    expect((await old2.waitFor("history")).messages).toHaveLength(0);
    const http = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { headers: await headers(a) });
    expect(((await http.json()) as Message[]).length).toBe(0);
    const http2 = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages?cl=1`, { headers: await headers(a) });
    expect(((await http2.json()) as Message[]).filter((m) => m.callLog)).toHaveLength(1);
    // สายที่ไม่ได้รับ: การ์ด call เดิม (หน้าเก่าเห็นตามเดิม)
    ca.send({ t: "call", action: "invite", callId: "h2", video: false });
    await cb.waitFor("call", (m) => m.action === "invite" && m.callId === "h2");
    ca.send({ t: "call", action: "hangup", callId: "h2" });
    expect((await old.waitFor("message", (x) => !!x.message.call)).message.call).toEqual({ status: "no_answer", video: false });
    expect(ca.logs()).toHaveLength(1);
  });
});

describe("#call-history-legal: ดาวน์โหลดข้อมูลของคุณ", () => {
  it("การ์ดสายส่งออกเป็น ชนิด · สถานะ · ความยาว · กลุ่ม (ไม่มี cid) · ข้อความปกติ call = null", async () => {
    const { a, room, ca, cb } = await activeCall(true);
    await talked(room, 75);
    ca.send({ t: "call", action: "hangup", callId: "h1" });
    await cb.waitFor("message", (x) => !!x.message.callLog);
    ca.send({ t: "call", action: "invite", callId: "h2", video: false });
    await cb.waitFor("call", (m) => m.action === "invite" && m.callId === "h2");
    cb.send({ t: "call", action: "decline", callId: "h2" });
    await ca.waitFor("message", (x) => !!x.message.call);
    await stubOf(room).sendMessage(room, a, { content: "สวัสดี" });
    const out = await stubOf(room).exportAuthor(a);
    const calls = out.filter((m) => m.call).map((m) => m.call);
    expect(calls).toHaveLength(2);
    const ans = calls.find((c) => c!.status === "answered")!;
    expect(ans).toMatchObject({ kind: "video", status: "answered", group: false });
    expect(ans.dur).toBeGreaterThanOrEqual(75);
    expect(ans.dur).toBeLessThan(85);
    expect(calls.find((c) => c!.status !== "answered")).toEqual({ kind: "voice", status: "declined", dur: null, group: false });
    expect(JSON.stringify(out)).not.toContain("cid");
    expect(JSON.stringify(out)).not.toContain('"h1"');
    expect(out.find((m) => m.content === "สวัสดี")!.call).toBeNull();
  });
});

describe("#call-history: สายกลุ่ม", () => {
  it("มีคนรับ → การ์ด สายกลุ่ม + ความยาว (ผู้เขียน = คนเริ่ม) · ไม่มีใครรับ = การ์ดไม่ได้รับเดิม", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    for (const [x, y] of [[a, b], [a, c], [b, c]]) await befriend(x, y);
    const g = `dm:${await createGroupDm(ctxOf(a), [b, c], "Squad")}`;
    const rb = await connect(b, g);
    const stub = stubOf(g);
    await stub.voiceJoin(g, a, "sess-a");
    await stub.voiceJoin(g, b, "sess-b");
    await sql(g, (s) => {
      const v = JSON.parse(s.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'gcall'").toArray()[0].value as string);
      s.exec("UPDATE meta SET value = ? WHERE key = 'gcall'", JSON.stringify({ ...v, answeredAt: v.answeredAt - 65_000 }));
    });
    await stub.voiceLeave(g, a);
    await stub.voiceLeave(g, b);
    const m = (await rb.waitFor("message", (x) => !!x.message.callLog)).message;
    expect(m.author_id).toBe(a);
    expect(m.callLog).toMatchObject({ group: true, video: false });
    expect(m.callLog!.dur).toBeGreaterThanOrEqual(65);
    expect(m.callLog!.dur).toBeLessThan(70);
    // รอบสอง ไม่มีใครรับ
    await stub.voiceJoin(g, a, "sess-a2");
    await stub.voiceLeave(g, a);
    expect((await rb.waitFor("message", (x) => !!x.message.call)).message.call).toEqual({ status: "no_answer", video: false });
    expect(rb.logs()).toHaveLength(1);
  });
});

describe("#call-history: รูปแบบความยาว", () => {
  it("5:32 · 0:07 · 1:05:32", () => {
    expect(callDur(332)).toBe("5:32");
    expect(callDur(7)).toBe("0:07");
    expect(callDur(3932)).toBe("1:05:32");
  });
});
