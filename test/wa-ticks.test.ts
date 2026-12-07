/** #arena-wa-mode ข้อ 2: ติ๊ก ส่งแล้ว/ถึงแล้ว/อ่านแล้ว + สวิตช์ "แสดงว่าอ่านแล้ว" แบบ WhatsApp (ปิดฝั่งใด = ไม่เห็นทั้งคู่) */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { HubServerMsg } from "../src/realtime/user-hub";
import type { ServerMsg } from "../src/realtime/protocol";
import { peerTicks } from "../src/server/services/chats";
import { startDm } from "../src/server/services/dm";
import { myProfileSettings, setPrivacy } from "../src/server/services/profile-settings";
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

async function pair() {
  const a = await mkUser();
  const b = await mkUser();
  await befriend(a, b);
  return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
}

describe("ติ๊กแบบ WhatsApp", () => {
  it("อีกฝ่ายเปิดแอปอยู่ (hub) → ข้อความ 'ถึงแล้ว' ทันที · เปิดห้องอ่าน → 'อ่านแล้ว'", async () => {
    const { a, b, room: r } = await pair();
    const hb = await hub(b);
    const ra = await room(a, r);
    ra.send({ t: "send", nonce: "d1", content: "hi" });
    const d = await ra.wait((m) => m.t === "delivered");
    expect(d).toMatchObject({ user_id: b });
    const rb = await room(b, r);
    rb.send({ t: "read" });
    expect(await ra.wait((m) => m.t === "read")).toMatchObject({ user_id: b });
    const t = await peerTicks(ctxOf(a), r);
    expect(t.readAt).toBeGreaterThan(0);
    expect(t.deliveredAt).toBeGreaterThanOrEqual(t.readAt!);
    for (const s of [hb, ra, rb]) s.ws.close();
  });

  it("เปิดแอปทีหลัง = ถึงแล้ว (เห็นล่าสุดอัปเดตตอนต่อ hub)", async () => {
    const { a, b, room: r } = await pair();
    const before = await peerTicks(ctxOf(a), r);
    expect(before.deliveredAt).toBeNull();
    const hb = await hub(b);
    expect((await peerTicks(ctxOf(a), r)).deliveredAt).toBeGreaterThan(0);
    hb.ws.close();
  });

  it("ปิด 'แสดงว่าอ่านแล้ว' ฝั่งใดฝั่งหนึ่ง = ไม่มีติ๊กอ่านแล้วทั้งสองฝั่ง (ไม่ส่ง event + ไม่คืนเวลา) · ยังมี 'ถึงแล้ว'", async () => {
    const { a, b, room: r } = await pair();
    await setPrivacy(ctxOf(b), { read_receipts: false });
    expect((await myProfileSettings(ctxOf(b))).read_receipts).toBe(false);
    const ra = await room(a, r);
    const rb = await room(b, r);
    ra.send({ t: "send", nonce: "x", content: "yo" });
    await rb.wait((m) => m.t === "message");
    rb.send({ t: "read" });
    ra.send({ t: "read" });
    await new Promise((res) => setTimeout(res, 150));
    expect(ra.msgs.some((m) => m.t === "read")).toBe(false);
    expect(rb.msgs.some((m) => m.t === "read")).toBe(false); // ปิดแล้วก็ไม่เห็นของคนอื่น
    expect((await peerTicks(ctxOf(a), r)).readAt).toBeNull();
    expect((await peerTicks(ctxOf(b), r)).readAt).toBeNull();
    expect((await peerTicks(ctxOf(a), r)).deliveredAt).toBeGreaterThan(0);
    await setPrivacy(ctxOf(b), { read_receipts: true });
    expect((await peerTicks(ctxOf(a), r)).readAt).toBeGreaterThan(0);
    ra.ws.close();
    rb.ws.close();
  });
});
