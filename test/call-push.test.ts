/** #arena-call-push: push สายเข้า (ส่งซ้ำทุก ~5 วิ ≤45 วิ (#call-ring-max) · หยุดเมื่อรับ/วาง · แทนด้วยสายที่ไม่ได้รับ) · ไม่ push เมื่อเปิดห้องอยู่ · ตั้งค่าแยก · หลาย origin · ห้องส่วนตัวตัดข้อความ */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { b64u } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import type { ServerMsg } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });

async function vapid() {
  const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", k.privateKey)) as JsonWebKey;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", k.publicKey)) as ArrayBuffer);
  return { VAPID_PUBLIC_KEY: b64u.enc(pub), VAPID_PRIVATE_KEY: jwk.d!, VAPID_SUBJECT: "mailto:test@example.com" };
}
let VK: Awaited<ReturnType<typeof vapid>>;

/** อุปกรณ์จำลอง: เก็บ private key ไว้ถอด payload */
async function device() {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const uaPub = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const bs = (u: Uint8Array) => u as unknown as BufferSource;
  const te = (s: string) => new TextEncoder().encode(s);
  const cat = (...p: Uint8Array[]) => {
    const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0));
    let i = 0;
    for (const x of p) {
      o.set(x, i);
      i += x.length;
    }
    return o;
  };
  const hk = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bs(salt), info: bs(info) }, await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]), n * 8));
  const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
  return {
    endpoint,
    keys: { p256dh: b64u.enc(uaPub), auth: b64u.enc(auth) },
    async decrypt(body: Uint8Array) {
      const salt = body.slice(0, 16);
      const idlen = body[20];
      const asPub = body.slice(21, 21 + idlen);
      const asKey = await crypto.subtle.importKey("raw", bs(asPub), { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.privateKey, 256));
      const ikm = await hk(auth, shared, cat(te("WebPush: info\0"), uaPub, asPub), 32);
      const cek = await hk(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await hk(salt, ikm, te("Content-Encoding: nonce\0"), 12);
      const key = await crypto.subtle.importKey("raw", bs(cek), "AES-GCM", false, ["decrypt"]);
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(nonce) }, key, bs(body.slice(21 + idlen))));
      return JSON.parse(new TextDecoder().decode(pt.slice(0, -1))) as Record<string, unknown>;
    },
  };
}
type Dev = Awaited<ReturnType<typeof device>>;

/** push ที่ส่งออก (ดักที่ fetch) → ถอดตามอุปกรณ์ */
let sent: { url: string; body: Uint8Array; headers: Headers }[] = [];
let gone = new Set<string>();
beforeEach(async () => {
  VK ??= await vapid();
  sent = [];
  gone = new Set();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://fcm.googleapis.com/")) {
      sent.push({ url, body: new Uint8Array(init!.body as ArrayBuffer), headers: new Headers(init!.headers) });
      return new Response(null, { status: gone.has(url) ? 410 : 201 });
    }
    return new Response("unexpected", { status: 500 });
  });
});
afterEach(() => vi.restoreAllMocks());
const got = (d: Dev) => Promise.all(sent.filter((s) => s.url === d.endpoint).map((s) => d.decrypt(s.body)));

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
}
async function connect(uid: string, room: string, away = false) {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}${away ? "?away=1" : ""}`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`ws ${res.status}`);
  const c = new Client(res.webSocket);
  await c.waitFor("hello");
  return c;
}

/** a โทรหา b ใน DM · b มีอุปกรณ์ลงทะเบียน · DO ของห้องมีคีย์ VAPID */
async function setup() {
  const a = await mkUser();
  const b = await mkUser();
  const server = await S.createServer(ctxOf(a), { name: "Push srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  const dev = await device();
  await Push.subscribe(ctxOf(b), dev);
  const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
  await runInDurableObject(stub, (inst) => {
    const o = inst as unknown as { env: Env };
    o.env = { ...o.env, ...VK };
  });
  return { a, b, room, dev, stub };
}
type Job = { id: number; kind: string; content: string | null; created_at: number };
const outbox = (stub: DurableObjectStub) =>
  runInDurableObject(stub, (_i, state) => state.storage.sql.exec<Job>("SELECT id, kind, content, created_at FROM push_outbox ORDER BY id").toArray());
/** เลื่อนเวลา: ให้งาน push ที่รออยู่ถึงกำหนดทันที (และเลื่อนเวลาเริ่มสายถอยหลัง) */
const fastForward = (stub: DurableObjectStub, ms: number) =>
  runInDurableObject(stub, (_i, state) => {
    for (const j of state.storage.sql.exec<Job>("SELECT * FROM push_outbox").toArray()) {
      const [k, id, t0] = (j.content ?? "").split("|");
      const content = j.kind === "call" ? `${k}|${id}|${Number(t0) - ms}` : j.content;
      state.storage.sql.exec("UPDATE push_outbox SET created_at = ?, content = ? WHERE id = ?", Date.now() - 1, content, j.id);
    }
  });
const until = async (f: () => Promise<boolean>, ms = 3000) => {
  const s = Date.now();
  while (!(await f())) {
    if (Date.now() - s > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe("#arena-call-push: สายเข้า", () => {
  it("ปลายสายไม่ได้เปิดแอป → push ด่วน (TTL = เวลาดังที่เหลือ 45 · tag call-<id> · ปุ่มรับ/ปฏิเสธ) ส่งซ้ำทุก ~5 วิ → รับสาย = หยุด + แทนด้วย 'รับสายแล้ว'", async () => {
    const { a, b, room, dev, stub } = await setup();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "p1", video: true });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    const [first] = await got(dev);
    expect(first).toMatchObject({ kind: "call", tag: "call-p1", url: `/c/${encodeURIComponent(room)}?answer=p1`, call: { room, id: "p1" } });
    expect(String(first.title)).toMatch(/^วิดีโอคอลเข้าจาก /);
    expect(first.actions).toEqual({ answer: "รับ", decline: "ปฏิเสธ" });
    const h = sent[0].headers;
    expect(h.get("urgency")).toBe("high");
    expect(h.get("ttl")).toBe("45");
    // รอบถัดไปนัดไว้ ~5 วิ
    const next = (await outbox(stub)).filter((j) => j.kind === "call");
    expect(next).toHaveLength(1);
    expect(next[0].created_at - Date.now()).toBeGreaterThan(3000);
    await fastForward(stub, 5000);
    await runDurableObjectAlarm(stub);
    expect(await got(dev)).toHaveLength(2);
    expect(Number(sent.at(-1)!.headers.get("ttl"))).toBeLessThanOrEqual(40); // TTL ลดตามเวลาที่เหลือ
    // b เปิดแอป (ห้องนี้) แล้วกดรับ → ไม่มีงาน call ค้าง · ส่ง call_end answered tag เดิม
    const cb = await connect(b, room);
    cb.send({ t: "call", action: "accept", callId: "p1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await until(async () => !(await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    const all = await got(dev);
    expect(all.filter((p) => p.kind === "call")).toHaveLength(2);
    expect(all.at(-1)).toMatchObject({ kind: "call_end", tag: "call-p1", ended: "answered", title: "รับสายแล้ว" });
    ca.ws.close();
    cb.ws.close();
  });

  it("#call-ring-max ①: ผู้รับมี 2 เครื่อง → ทั้งสองเครื่องได้สายเข้าทุกรอบ จนครบ 45 วิ (ไม่หยุดเพราะเครื่องหนึ่งเปิดแอป)", async () => {
    const { a, b, room, dev, stub } = await setup();
    const dev2 = await device();
    await Push.subscribe(ctxOf(b), dev2);
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "pm", video: false });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    for (const t of [5000, 5000, 5000]) {
      await fastForward(stub, t);
      await runDurableObjectAlarm(stub);
    }
    expect((await got(dev)).filter((p) => p.kind === "call")).toHaveLength(4);
    expect((await got(dev2)).filter((p) => p.kind === "call")).toHaveLength(4);
    expect((await outbox(stub)).filter((j) => j.kind === "call")).toHaveLength(1); // 20 วิ ยังนัดรอบต่อไป
    ca.send({ t: "call", action: "hangup", callId: "pm" });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call_end"));
    await runDurableObjectAlarm(stub);
    for (const d of [dev, dev2]) expect((await got(d)).at(-1)).toMatchObject({ kind: "call_end", tag: "call-pm", ended: "missed" });
    ca.ws.close();
  });

  it("ภาษาของผู้รับ: เลือกเวียดนาม (ui_locale = vi) → แจ้งเตือนสายเป็นภาษาเวียดนาม", async () => {
    const { a, b, room, dev, stub } = await setup();
    await env.DB.prepare("UPDATE profiles SET ui_locale = 'vi' WHERE id = ?").bind(b).run();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "pv", video: false });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    const [first] = await got(dev);
    expect(String(first.title)).toMatch(/^Cuộc gọi đến từ /);
    expect(first.actions).toEqual({ answer: "Trả lời", decline: "Từ chối" });
    ca.ws.close();
  });

  it("ไม่รับครบ 45 วิ → หยุดส่งซ้ำ · ผู้โทรวาง = 'สายที่ไม่ได้รับ' tag เดิม + ปุ่มโทรกลับ", async () => {
    const { a, room, dev, stub } = await setup();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "p2", video: false });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await fastForward(stub, 42_000); // เริ่มดังมาแล้ว 42 วิ
    await runDurableObjectAlarm(stub);
    expect(await got(dev)).toHaveLength(1);
    expect((await outbox(stub)).filter((j) => j.kind === "call")).toHaveLength(0); // ครบ 45 วิ ไม่นัดซ้ำ
    ca.send({ t: "call", action: "hangup", callId: "p2" });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call_end"));
    await runDurableObjectAlarm(stub);
    const last = (await got(dev)).at(-1)!;
    expect(last).toMatchObject({ kind: "call_end", tag: "call-p2", ended: "missed" });
    expect(String(last.title)).toMatch(/^สายที่ไม่ได้รับจาก /);
    expect(last.actions).toEqual({ callback: "โทรกลับ" });
    expect(last.callback).toBe(`/c/${encodeURIComponent(room)}?callback=voice`);
    ca.ws.close();
  });

  it("ปลายสายเปิดห้องอยู่ (เห็นจอ) = ไม่ push · จอดับ (vis hidden) = push ทันที ไม่ต้องรอ socket หมดอายุ", async () => {
    const { a, b, room, dev, stub } = await setup();
    const cb = await connect(b, room);
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "p3", video: false });
    await cb.waitFor("call", (m) => m.action === "invite");
    expect((await outbox(stub)).filter((j) => j.kind === "call")).toHaveLength(0);
    ca.send({ t: "call", action: "hangup", callId: "p3" });
    await cb.waitFor("call", (m) => m.action === "hangup");
    await runDurableObjectAlarm(stub);
    sent = [];
    cb.send({ t: "vis", hidden: true });
    await new Promise((r) => setTimeout(r, 50));
    ca.send({ t: "call", action: "invite", callId: "p4", video: false });
    await cb.waitFor("call", (m) => m.action === "invite" && m.callId === "p4"); // socket ยังได้ invite (เผื่อจอเปิดกลับ)
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    expect((await got(dev)).map((p) => p.tag)).toEqual(["call-p4"]);
    // เปิดจอกลับ → รอบถัดไปไม่ส่ง
    cb.send({ t: "vis", hidden: false });
    await new Promise((r) => setTimeout(r, 50));
    await fastForward(stub, 5000);
    await runDurableObjectAlarm(stub);
    expect(await got(dev)).toHaveLength(1);
    ca.ws.close();
    cb.ws.close();
  });

  it("ปิดแจ้งเตือนสาย (calls=0) = ไม่ส่งสาย แต่ข้อความยังส่ง · ห้องส่วนตัวตัดข้อความสั้น", async () => {
    const { b, room, dev } = await setup();
    await Push.setPrefs(ctxOf(b), { calls: false });
    const E = { ...env, ...VK } as Env;
    expect(await Push.deliver(E, { users: [b], room, title: "x", body: "y", url: "/", kind: "call", tag: "call-z" })).toBe(0);
    const long = "ก".repeat(300);
    expect(await Push.deliver(E, { users: [b], room, title: "Nok", body: long, url: "/c/x" })).toBe(1);
    const [p] = await got(dev);
    expect(String(p.body).length).toBeLessThanOrEqual(Push.PRIVATE_SNIPPET + 1);
    await Push.setPrefs(ctxOf(b), { msgs: false, calls: true });
    expect(await Push.deliver(E, { users: [b], room, title: "Nok", body: "hi", url: "/c/x" })).toBe(0);
    expect(await Push.pushStatus(ctxOf(b))).toMatchObject({ calls: true, msgs: false });
  });
});

describe("#arena-call-push: อุปกรณ์", () => {
  it("ลงทะเบียน/ลบ · 404 = ลบ subscription · origin อื่นต้องอยู่ใน PUSH_EXTRA_ORIGINS (เฟส 2 app shell) → URL เต็ม", async () => {
    const u = await mkUser();
    const d1 = await device();
    const d2 = await device();
    const self = "https://arena.aaiixz.com";
    expect(Push.pushOrigin(env, self, self)).toBeNull();
    expect(Push.pushOrigin(env, null, self)).toBeNull();
    expect(() => Push.pushOrigin(env, "https://evil.example", self)).toThrow();
    const E = { ...env, ...VK, PUSH_EXTRA_ORIGINS: "https://app.aaiixz.com", SITE_URL: self } as Env;
    expect(Push.pushOrigin(E, "https://app.aaiixz.com", self)).toBe("https://app.aaiixz.com");
    await Push.subscribe(ctxOf(u), d1);
    const st = await Push.subscribe(ctxOf(u), d2, "https://app.aaiixz.com");
    expect(st.devices).toBe(2);
    expect(await Push.deliver(E, { users: [u], title: "t", body: "b", url: "/c/x", site: self })).toBe(2);
    expect((await got(d1))[0].url).toBe("/c/x");
    expect((await got(d2))[0].url).toBe(`${self}/c/x`);
    gone.add(d1.endpoint); // 410/404 = ลบ
    await Push.deliver(E, { users: [u], title: "t", body: "b", url: "/" });
    expect((await Push.pushStatus(ctxOf(u))).devices).toBe(1);
    await Push.unsubscribe(ctxOf(u), d2.endpoint);
    expect((await Push.pushStatus(ctxOf(u))).devices).toBe(0);
    await expect(Push.subscribe(ctxOf(u), { endpoint: "https://evil.example/x", keys: d1.keys })).rejects.toEqual(code("invalid_endpoint"));
  });
});

describe("#arena-call-push: ข้อความ", () => {
  it("เปิดห้องนั้นอยู่ = ไม่ push · จอดับ (vis hidden) = push · DM ตัดข้อความสั้น", async () => {
    const { a, b, room, dev, stub } = await setup();
    const cb = await connect(b, room);
    const ca = await connect(a, room);
    ca.send({ t: "send", nonce: "m1", content: "เห็นอยู่" });
    await cb.waitFor("message");
    await new Promise((r) => setTimeout(r, 50));
    if ((await outbox(stub)).length) {
      await fastForward(stub, 0);
      await runDurableObjectAlarm(stub);
    }
    expect(await got(dev)).toHaveLength(0);
    cb.send({ t: "vis", hidden: true });
    await new Promise((r) => setTimeout(r, 50));
    // ล้าง hub_seen (ในเทสต์ไม่มีแท็บอื่น) แล้วส่งใหม่
    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("DELETE FROM meta WHERE key = 'hub_seen'"));
    ca.send({ t: "send", nonce: "m2", content: "x".repeat(200) });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "msg"));
    await fastForward(stub, 0);
    await runDurableObjectAlarm(stub);
    const [p] = await got(dev);
    expect(p).toMatchObject({ url: `/c/${encodeURIComponent(room)}`, tag: room });
    expect(String(p.body).length).toBeLessThanOrEqual(Push.PRIVATE_SNIPPET + 1);
    ca.ws.close();
    cb.ws.close();
  });
});
