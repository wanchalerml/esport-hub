/** #esport-realtime: UserHub ต่อผู้ใช้ — session/active ตอนต่อ · event ข้อความใหม่/สายเข้า/เพื่อน · บล็อกไม่ได้ event · sync ส่วนที่พลาด · ปฏิเสธสายจากหน้าอื่น */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { HubServerMsg } from "../src/realtime/user-hub";
import type { ServerMsg } from "../src/realtime/protocol";
import { blockUser } from "../src/server/services/blocks";
import { createGroupDm, startDm } from "../src/server/services/dm";
import { sendFriendRequest } from "../src/server/services/friends";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
class Sock<T extends { t: string }> {
  msgs: T[] = [];
  closed: number | null = null;
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
    ws.addEventListener("close", (e) => (this.closed = e.code));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async wait(pred: (m: T) => boolean, ms = 3000): Promise<T> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = this.msgs.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timeout");
  }
}
async function hub(uid: string) {
  const res = await SELF.fetch(`${ORIGIN}/api/hub`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`hub ${res.status}`);
  const s = new Sock<HubServerMsg>(res.webSocket);
  await s.wait((m) => m.t === "hello");
  return s;
}
async function room(uid: string, r: string) {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(r)}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  const s = new Sock<ServerMsg>(res.webSocket!);
  await s.wait((m) => m.t === "hello");
  return s;
}
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
const isEv = (t: string) => (m: HubServerMsg) => m.t === "ev" && m.ev.t === t;

describe("UserHub", () => {
  it("ไม่ล็อกอิน = ต่อไม่ได้ · ต่อได้เฉพาะ hub ของตัวเอง", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/hub`, { headers: { Origin: ORIGIN, Upgrade: "websocket" } });
    expect(r.status).toBe(401);
    const r2 = await SELF.fetch(`${ORIGIN}/api/hub`, { headers: { ...(await headers(await mkUser())), Origin: "https://evil.example", Upgrade: "websocket" } });
    expect(r2.status).toBe(403);
  });

  it("ข้อความใหม่ใน DM → รายการแชทของอีกฝ่ายได้ event ทันที (ตัวอย่าง + ชื่อผู้ส่ง) · ผู้ส่งไม่ได้", async () => {
    const a = await mkUser({ name: "Ann" });
    const b = await mkUser();
    await befriend(a, b);
    const r = `dm:${await startDm(ctxOf(a), b)}`;
    const hb = await hub(b);
    const ha = await hub(a);
    const ra = await room(a, r);
    ra.send({ t: "send", nonce: "n1", content: "สวัสดี realtime" });
    expect(await ra.wait((m) => m.t === "ack")).toMatchObject({ nonce: "n1" });
    const ev = (await hb.wait(isEv("chat"))) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ev.ev).toMatchObject({ t: "chat", room: r, preview: "สวัสดี realtime", authorName: "Ann" });
    await new Promise((x) => setTimeout(x, 100));
    expect(ha.msgs.some(isEv("chat"))).toBe(false);
    for (const s of [ha, hb, ra]) s.ws.close();
  });

  it("กลุ่ม: คนที่บล็อกผู้ส่งไม่ได้ event", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    for (const [x, y] of [[a, b], [a, c], [b, c]]) await befriend(x, y);
    const g = `dm:${await createGroupDm(ctxOf(a), [b, c], "Squad")}`;
    await blockUser(ctxOf(c), a);
    const hb = await hub(b);
    const hc = await hub(c);
    const ra = await room(a, g);
    ra.send({ t: "send", nonce: "g1", content: "hi all" });
    await hb.wait(isEv("chat"));
    await new Promise((x) => setTimeout(x, 150));
    expect(hc.msgs.some(isEv("chat"))).toBe(false);
    for (const s of [hb, hc, ra]) s.ws.close();
  });

  it("#typing-status: กลุ่ม — คนพิมพ์/อัดเสียง → รายการแชทของสมาชิกได้ pulse ชั่วคราว (ไม่เก็บ/ไม่มี seq) · คนบล็อกไม่ได้ · ปิดแสดงสถานะ = ไม่ส่งเลย", async () => {
    const [a, b, c, d] = [await mkUser({ name: "Typer" }), await mkUser(), await mkUser(), await mkUser()];
    for (const [x, y] of [[a, b], [a, c], [b, c], [a, d], [b, d]]) await befriend(x, y);
    const g = `dm:${await createGroupDm(ctxOf(a), [b, c, d], "Squad")}`;
    await blockUser(ctxOf(c), a);
    const hb = await hub(b);
    const hc = await hub(c);
    const rd = await room(d, g); // d เปิดห้องอยู่ = ได้ทาง WebSocket ห้อง ไม่ต้องส่งเข้า hub
    const hd = await hub(d);
    const ra = await room(a, g);
    ra.send({ t: "typing" });
    const p = (await hb.wait((m) => m.t === "pulse")) as Extract<HubServerMsg, { t: "pulse" }>;
    expect(p.ev).toEqual({ t: "typing", room: g, user: a, name: "Typer" });
    expect((await rd.wait((m) => m.t === "typing")) as Extract<ServerMsg, { t: "typing" }>).toMatchObject({ user_id: a });
    // อัดเสียง = kind voice (คนละช่องกับพิมพ์ ไม่ติด throttle)
    ra.send({ t: "typing", kind: "voice" });
    expect(((await hb.wait((m) => m.t === "pulse" && m.ev.kind === "voice")) as Extract<HubServerMsg, { t: "pulse" }>).ev.user).toBe(a);
    expect((await rd.wait((m) => m.t === "typing" && m.kind === "voice")).t).toBe("typing");
    // ไม่เก็บใน hub: ต่อใหม่ sync แล้วไม่มี typing
    hb.send({ t: "sync", after: 0 });
    const s = (await hb.wait((m) => m.t === "sync")) as Extract<HubServerMsg, { t: "sync" }>;
    expect(s.events.map((e) => (e.ev as { t: string }).t)).not.toContain("typing");
    await new Promise((x) => setTimeout(x, 150));
    expect(hc.msgs.some((m) => m.t === "pulse")).toBe(false); // บล็อกกัน
    expect(hd.msgs.some((m) => m.t === "pulse")).toBe(false); // อยู่ในห้องแล้ว
    // b ปิด "แสดงสถานะออนไลน์" → พิมพ์แล้วไม่มีใครรู้ (ทั้งในห้องและรายการแชท)
    await env.DB.prepare("UPDATE profiles SET show_online = 0 WHERE id = ?").bind(b).run();
    const ha = await hub(a);
    ra.ws.close();
    const rb = await room(b, g);
    rb.send({ t: "typing" });
    rb.send({ t: "typing", kind: "voice" });
    await new Promise((x) => setTimeout(x, 200));
    expect(rd.msgs.some((m) => m.t === "typing" && m.user_id === b)).toBe(false);
    expect(ha.msgs.some((m) => m.t === "pulse")).toBe(false);
    for (const x of [hb, hc, hd, rd, rb, ha]) x.ws.close();
  });

  it("คำขอเพื่อน → อีกฝ่ายได้ event friends · หลุดแล้วขอ sync ได้ event ที่พลาด", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const hb = await hub(b);
    const seq0 = (hb.msgs[0] as { seq: number }).seq;
    hb.ws.close();
    await sendFriendRequest(ctxOf(a), { user_id: b }).catch(() => null);
    // ต่อใหม่ → sync after seq0
    const hb2 = await hub(b);
    hb2.send({ t: "sync", after: seq0 });
    const s = (await hb2.wait((m) => m.t === "sync")) as Extract<HubServerMsg, { t: "sync" }>;
    expect(s.full).toBe(false);
    expect(s.events.map((e) => e.ev.t)).toContain("friends");
    hb2.ws.close();
  });

  it("สายเข้า: คนรับที่อยู่หน้าอื่นได้ ring ทันที · ปฏิเสธจากหน้าอื่น = จบสาย + การ์ดปฏิเสธ + end", async () => {
    const a = await mkUser({ name: "Caller" });
    const b = await mkUser();
    await befriend(a, b);
    const r = `dm:${await startDm(ctxOf(a), b)}`;
    const hb = await hub(b);
    const ra = await room(a, r);
    ra.send({ t: "call", action: "invite", callId: "k1", video: false });
    const ring = (await hb.wait(isEv("call"))) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ring.ev).toMatchObject({ action: "ring", callId: "k1", name: "Caller", room: r });
    expect(await ra.wait((m) => m.t === "call" && m.action === "ringing")).toMatchObject({ here: true }); // มีหน้าแอปเปิดอยู่
    const res = await SELF.fetch(`${ORIGIN}/api/calls/decline`, { method: "POST", headers: { ...(await headers(b)), "Content-Type": "application/json" }, body: JSON.stringify({ room: r, callId: "k1" }) });
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    await ra.wait((m) => m.t === "call" && m.action === "decline");
    expect((await ra.wait((m) => m.t === "message" && !!m.message.call)) as Extract<ServerMsg, { t: "message" }>).toMatchObject({ message: { call: { status: "declined" } } });
    await hb.wait((m) => m.t === "ev" && m.ev.t === "call" && m.ev.action === "end");
    // คนนอกปฏิเสธแทนไม่ได้
    const c = await mkUser();
    const bad = await SELF.fetch(`${ORIGIN}/api/calls/decline`, { method: "POST", headers: { ...(await headers(c)), "Content-Type": "application/json" }, body: JSON.stringify({ room: r, callId: "k1" }) });
    expect(bad.status).toBe(403);
    hb.ws.close();
    ra.ws.close();
  });

  it("โทรกลุ่ม: คนแรกเข้าห้องเสียง = เรียกสมาชิกพร้อมกัน (ยกเว้นคนที่บล็อก) · ไม่มีใครรับ + ออกหมด = จบ + การ์ดในแชทกลุ่ม · DM 1:1 ใช้ห้องเสียงไม่ได้", async () => {
    const [a, b, c] = [await mkUser({ name: "Lead" }), await mkUser(), await mkUser()];
    for (const [x, y] of [[a, b], [a, c], [b, c]]) await befriend(x, y);
    const g = `dm:${await createGroupDm(ctxOf(a), [b, c], "Squad")}`;
    await blockUser(ctxOf(c), a);
    const hb = await hub(b);
    const hc = await hub(c);
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(g));
    await stub.voiceJoin(g, a, "sess-a");
    const ring = (await hb.wait(isEv("call"))) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ring.ev).toMatchObject({ action: "ring", group: true, room: g, name: "Lead" });
    await new Promise((x) => setTimeout(x, 150));
    expect(hc.msgs.some(isEv("call"))).toBe(false);
    const rb = await room(b, g);
    expect(rb.msgs.find((m) => m.t === "voice")).toBeTruthy(); // แถบ "สายกลุ่มกำลังคุย"
    await stub.voiceLeave(g, a);
    await hb.wait((m) => m.t === "ev" && m.ev.t === "call" && m.ev.action === "end");
    await rb.wait((m) => m.t === "message" && !!m.message.call);
    const dm = `dm:${await startDm(ctxOf(a), b)}`;
    const r = await SELF.fetch(`${ORIGIN}/api/calls/voice/join`, { method: "POST", headers: { ...(await headers(a)), "Content-Type": "application/json" }, body: JSON.stringify({ room: dm }) });
    expect(r.status).toBe(422);
    for (const s of [hb, hc, rb]) s.ws.close();
  });

  it("ตัวเลขยังไม่อ่าน: DM นับ · อ่านแล้ว = 0 · ปิดเสียงไม่นับ · ห้องเซิร์ฟเวอร์นับเฉพาะ @แท็ก", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await befriend(a, b);
    const r = `dm:${await startDm(ctxOf(a), b)}`;
    const hb = await hub(b);
    const ra = await room(a, r);
    for (const n of ["1", "2", "3"]) ra.send({ t: "send", nonce: `b${n}`, content: `msg ${n}` });
    await hb.wait((m) => m.t === "ev" && m.badge.total === 3);
    expect((hb.msgs.at(-1) as Extract<HubServerMsg, { t: "ev" }>).badge.rooms[r]).toBe(3);
    // b เปิดห้องแล้วอ่าน → 0 ทุกแท็บ
    const rb = await room(b, r);
    rb.send({ t: "read" });
    await hb.wait((m) => m.t === "ev" && m.ev.t === "read" && m.badge.total === 0);
    // ปิดเสียง → ข้อความใหม่ขึ้นในรายการ แต่ไม่นับ
    await env.DB.prepare("INSERT INTO chat_mutes (user_id, room, until, created_at) VALUES (?, ?, NULL, 0)").bind(b, r).run();
    const before = hb.msgs.length;
    ra.send({ t: "send", nonce: "m1", content: "muted msg" });
    const ev = (await hb.wait((m) => m.t === "ev" && m.ev.t === "chat" && hb.msgs.indexOf(m) >= before)) as Extract<HubServerMsg, { t: "ev" }>;
    expect(ev.badge.total).toBe(0);
    for (const s of [hb, ra, rb]) s.ws.close();
  });
});
