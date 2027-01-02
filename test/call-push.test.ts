/** #arena-call-push + #call-push-fcm (FCM HTTP v1 จำลอง · ไม่ยิง Google จริง): push สายเข้า (ส่งซ้ำทุก ~5 วิ ≤45 วิ (#call-ring-max) · หยุดเมื่อรับ/วาง · แทนด้วยสายที่ไม่ได้รับ) · ไม่ push เมื่อเปิดห้องอยู่ · ตั้งค่าแยก · หลาย origin · ห้องส่วนตัวตัดข้อความ */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { b64u } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { resetFcmCache } from "../src/server/push/fcm";
import * as TestCall from "../src/server/services/test-call";
import * as TestCallResults from "../src/server/services/test-call-results";
import { makeCtx } from "../src/server/ctx";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import type { ServerMsg } from "../src/realtime/protocol";
import { maybeAlert } from "../src/server/services/client-error-alert";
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

/** #call-push-fcm: service account จำลอง (RSA 2048 สร้างในเทสต์) · token_uri ใน JSON ชี้ที่อื่น = ต้องไม่ถูกใช้ */
async function serviceAccount() {
  const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
  let bin = "";
  for (const x of der) bin += String.fromCharCode(x);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  const json = JSON.stringify({ type: "service_account", project_id: "arena-test", client_email: "fcm@arena-test.iam.gserviceaccount.com", private_key: pem, token_uri: "https://evil.example/token" });
  return { pub: k.publicKey, json };
}
let SA: Awaited<ReturnType<typeof serviceAccount>>;
type FcmSent = { url: string; auth: string | null; message: { token: string; data: Record<string, string>; android: { priority: string; ttl: string; collapse_key?: string } } };
let fcmSent: FcmSent[] = [];
let oauth: { url: string; body: string }[] = [];
/** คำตอบของ FCM ต่อ token (ไม่ตั้ง = 200) */
let fcmReply = new Map<string, () => Response>();
const APP = { app: "com.aaiixz.arena", ver: "1.4.0" };
const fcmToken = (tag: string) => `${tag}:APA91b${"x".repeat(140)}`;

/**
 * #call-fcm-reserved-key: key สงวนของ FCM data (เอกสาร FCM HTTP v1 Message.data) — ตรวจแยกจากโค้ดจริง
 * ทุก FCM ที่ส่งในไฟล์นี้ (ข้อความ · สาย · call_end · สายทดสอบ) ต้องไม่มี · ถูกกันก่อนส่ง (RESERVED_KEY ใน log) ก็นับเป็นแดง
 */
const RESERVED = (k: string) => k === "from" || k === "message_type" || /^(google|gcm)/i.test(k);
let reservedSeen: string[] = [];
const kindsSeen = new Set<string>();
/** push ที่ส่งออก (ดักที่ fetch) → ถอดตามอุปกรณ์ */
let sent: { url: string; body: Uint8Array; headers: Headers }[] = [];
let gone = new Set<string>();
beforeEach(async () => {
  VK ??= await vapid();
  SA ??= await serviceAccount();
  sent = [];
  gone = new Set();
  fcmSent = [];
  oauth = [];
  fcmReply = new Map();
  resetFcmCache();
  reservedSeen = [];
  vi.spyOn(console, "log"); // ยังพิมพ์ตามเดิม · ดู "[fcm] send_error RESERVED_KEY" ใน afterEach
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://oauth2.googleapis.com/") || url.startsWith("https://evil.example/")) {
      oauth.push({ url, body: String(init!.body) });
      return Response.json({ access_token: "ya29.test-access", expires_in: 3600, token_type: "Bearer" });
    }
    if (url.startsWith("https://fcm.googleapis.com/v1/")) {
      const m = JSON.parse(String(init!.body)).message as FcmSent["message"];
      fcmSent.push({ url, auth: new Headers(init!.headers).get("authorization"), message: m });
      const bad = Object.keys(m.data).filter(RESERVED);
      if (bad.length) reservedSeen.push(`${m.data.t}: ${bad.join(",")}`);
      kindsSeen.add(m.data.test === "true" ? `${m.data.t}+test` : m.data.t);
      // แบบ Google จริง: key สงวน = 400 INVALID_ARGUMENT
      if (bad.length) return Response.json({ error: { code: 400, status: "INVALID_ARGUMENT", message: `Invalid data payload key: ${bad[0]}` } }, { status: 400 });
      return fcmReply.get(m.token)?.() ?? Response.json({ name: "projects/arena-test/messages/1" });
    }
    if (url.startsWith("https://fcm.googleapis.com/")) {
      sent.push({ url, body: new Uint8Array(init!.body as ArrayBuffer), headers: new Headers(init!.headers) });
      return new Response(null, { status: gone.has(url) ? 410 : 201 });
    }
    return new Response("unexpected", { status: 500 });
  });
});
/**
 * DO ที่เทสต์นี้ใช้ (ห้อง + UserHub) · afterEach ลบ alarm ที่ค้างก่อนคืน fetch จริง
 * → alarm ของเทสต์ก่อนหน้าไม่ส่ง push / ขอ access token เข้ามานับในเทสต์ถัดไป (#test-push-isolation)
 */
const used: DurableObjectStub[] = [];
const track = <T extends DurableObjectStub>(stub: T) => (used.push(stub), stub);
afterEach(async () => {
  for (const stub of used.splice(0)) await runInDurableObject(stub, (_i, state) => state.storage.deleteAlarm());
  const blocked = (vi.mocked(console.log).mock?.calls ?? []).map((c) => c.map(String).join(" ")).filter((l) => l.includes("RESERVED_KEY"));
  vi.restoreAllMocks();
  expect([...reservedSeen, ...blocked], "data ของ FCM มี key สงวนของ FCM").toEqual([]);
});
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

/** a โทรหา b ใน DM · b มีอุปกรณ์ลงทะเบียน · DO ของห้องมีคีย์ VAPID (web) และ/หรือ FCM_SERVICE_ACCOUNT + token แอป Android ของ b (fcm) */
async function setup(o: { web?: boolean; fcm?: boolean } = {}) {
  const web = o.web ?? true;
  const a = await mkUser({ name: "Nok" });
  const b = await mkUser();
  const server = await S.createServer(ctxOf(a), { name: "Push srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  const dev = await device();
  if (web) await Push.subscribe(ctxOf(b), dev);
  const token = fcmToken(b.slice(0, 8));
  if (o.fcm) await Push.registerFcm(ctxOf(b), { token, ...APP });
  const stub = track(env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)));
  for (const u of [a, b]) track(env.USER_HUB.get(env.USER_HUB.idFromName(u)));
  await runInDurableObject(stub, (inst) => {
    const x = inst as unknown as { env: Env };
    x.env = { ...x.env, ...(web ? VK : {}), ...(o.fcm ? { FCM_SERVICE_ACCOUNT: SA.json } : {}) };
  });
  return { a, b, room, dev, stub, token };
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
/** รอจน DO รับ vis แล้ว (socket ของผู้ใช้ away ตามค่า) — แทนการหน่วงเวลาคงที่ที่พังตอน CI ช้า */
const awayIs = (stub: DurableObjectStub, uid: string, v: boolean) =>
  until(() =>
    runInDurableObject(stub, (_i, state) =>
      state.getWebSockets().some((w) => {
        const a = w.deserializeAttachment() as { userId?: string; away?: boolean } | null;
        return a?.userId === uid && !!a.away === v;
      }),
    ),
  );
/**
 * รัน alarm จนอุปกรณ์ได้ push ครบ n อัน — alarm จริงของ DO อาจทำงานพร้อมกัน (runDurableObjectAlarm คืน false ระหว่างนั้น)
 * ถ้าอ่านผลทันทีจะได้ [] ตอน CI ช้า
 */
const alarmFor = async (stub: DurableObjectStub, d: Dev, n: number) => {
  await runDurableObjectAlarm(stub);
  await until(async () => (await runDurableObjectAlarm(stub), sent.filter((s) => s.url === d.endpoint).length >= n));
};
const until = async (f: () => Promise<boolean>, ms = 10_000) => {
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
    await alarmFor(stub, dev, 1);
    const [first] = await got(dev);
    expect(first).toMatchObject({ kind: "call", tag: "call-p1", url: `/chat/c/${encodeURIComponent(room)}?answer=p1`, call: { room, id: "p1" } });
    expect(String(first.title)).toMatch(/^วิดีโอคอลเข้าจาก /);
    expect(first.actions).toEqual({ answer: "รับ", decline: "ปฏิเสธ" });
    const h = sent.find((x) => x.url === dev.endpoint)!.headers; // เฉพาะเครื่องของเทสต์นี้
    expect(h.get("urgency")).toBe("high");
    expect(h.get("ttl")).toBe("45");
    // รอบถัดไปนัดไว้ ~5 วิ
    const next = (await outbox(stub)).filter((j) => j.kind === "call");
    expect(next).toHaveLength(1);
    expect(next[0].created_at - Date.now()).toBeGreaterThan(3000);
    await fastForward(stub, 5000);
    await alarmFor(stub, dev, 2);
    expect(await got(dev)).toHaveLength(2);
    expect(Number(sent.at(-1)!.headers.get("ttl"))).toBeLessThanOrEqual(40); // TTL ลดตามเวลาที่เหลือ
    // b เปิดแอป (ห้องนี้) แล้วกดรับ → ไม่มีงาน call ค้าง · ส่ง call_end answered tag เดิม
    const cb = await connect(b, room);
    cb.send({ t: "call", action: "accept", callId: "p1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await until(async () => !(await outbox(stub)).some((j) => j.kind === "call"));
    await alarmFor(stub, dev, 3);
    const all = await got(dev);
    expect(all.filter((p) => p.kind === "call")).toHaveLength(2);
    expect(all.at(-1)).toMatchObject({ kind: "call_end", tag: "call-p1", ended: "answered", title: "รับสายแล้ว" });
    ca.ws.close();
    cb.ws.close();
  });

  it("#call-ring-max ①: ผู้รับมี 2 เครื่อง (ไม่มีแท็บเปิด) → ทั้งสองเครื่องได้สายเข้าทุกรอบ จนครบ 45 วิ", async () => {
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
    await alarmFor(stub, dev, 1);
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
    await alarmFor(stub, dev, 1);
    expect(await got(dev)).toHaveLength(1);
    expect((await outbox(stub)).filter((j) => j.kind === "call")).toHaveLength(0); // ครบ 45 วิ ไม่นัดซ้ำ
    ca.send({ t: "call", action: "hangup", callId: "p2" });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call_end"));
    await alarmFor(stub, dev, 2);
    const last = (await got(dev)).at(-1)!;
    expect(last).toMatchObject({ kind: "call_end", tag: "call-p2", ended: "missed" });
    expect(String(last.title)).toMatch(/^สายที่ไม่ได้รับจาก /);
    expect(last.body).toBe("สายเสียง"); // #notify-look: คำแทน 📵
    expect(last.actions).toEqual({ callback: "โทรกลับ" });
    expect(last.callback).toBe(`${last.url}?callback=voice`); // ลิงก์เดียวกับ url ของห้อง (มี basePath /chat)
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
    await awayIs(stub, b, true);
    ca.send({ t: "call", action: "invite", callId: "p4", video: false });
    await cb.waitFor("call", (m) => m.action === "invite" && m.callId === "p4"); // socket ยังได้ invite (เผื่อจอเปิดกลับ)
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await alarmFor(stub, dev, 1);
    expect((await got(dev)).map((p) => p.tag)).toEqual(["call-p4"]);
    // เปิดจอกลับ → รอบถัดไปไม่ส่ง
    cb.send({ t: "vis", hidden: false });
    await awayIs(stub, b, false);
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
    expect((await got(d1))[0].url).toBe("/chat/c/x");
    expect((await got(d2))[0].url).toBe("https://app.aaiixz.com/chat/c/x"); // #arena-chat-same-origin: เปิดในแอป shell เดียวกัน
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
    await awayIs(stub, b, true);
    // ล้าง hub_seen (ในเทสต์ไม่มีแท็บอื่น) แล้วส่งใหม่
    await runInDurableObject(stub, (_i, state) => state.storage.sql.exec("DELETE FROM meta WHERE key = 'hub_seen'"));
    ca.send({ t: "send", nonce: "m2", content: "x".repeat(200) });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "msg"));
    await fastForward(stub, 0);
    await alarmFor(stub, dev, 1);
    const [p] = await got(dev);
    expect(p).toMatchObject({ url: `/chat/c/${encodeURIComponent(room)}`, tag: room });
    expect(String(p.body).length).toBeLessThanOrEqual(Push.PRIVATE_SNIPPET + 1);
    ca.ws.close();
    cb.ws.close();
  });
});

// ═════════════════════ #call-push-fcm: แอป Android (FCM HTTP v1 จำลอง) ═════════════════════

const fcmOf = (token: string) => fcmSent.filter((s) => s.message.token === token);
const fcmFor = async (stub: DurableObjectStub, token: string, n: number) => {
  await runDurableObjectAlarm(stub);
  await until(async () => (await runDurableObjectAlarm(stub), fcmOf(token).length >= n));
};
const fcmRows = (uid: string) => env.DB.prepare("SELECT token, app, ver FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at").bind(uid).all<{ token: string; app: string; ver: string | null }>().then((r) => r.results);
const b64json = (s: string) => JSON.parse(atob(s.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;

describe("#call-push-fcm: token ของแอป", () => {
  it("POST/DELETE /api/push/fcm: ต้องล็อกอิน · ตรวจ token/app/ver · ≤ 10 เครื่อง (ลบเก่าสุด) · เครื่องเดิมเปลี่ยนบัญชี = ย้าย · ลบได้เฉพาะของตัวเอง", async () => {
    const u = await mkUser();
    const v = await mkUser();
    const post = async (uid: string | null, body: unknown, method = "POST") =>
      SELF.fetch(`${ORIGIN}/api/push/fcm`, { method, headers: { ...(uid ? await headers(uid) : { Origin: ORIGIN }), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await post(null, { token: fcmToken("anon"), ...APP })).status).toBe(401);
    const r = await post(u, { token: fcmToken("t0"), ...APP });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, enabled: false }); // ยังไม่ใส่ secret = รับ token ไว้ แต่ยังไม่ส่ง
    expect((await post(u, { token: "short", ...APP })).status).toBe(422);
    expect((await post(u, { token: `${fcmToken("x")} <script>`, ...APP })).status).toBe(422);
    expect((await post(u, { token: fcmToken("t1"), app: "arena" })).status).toBe(422);
    expect((await post(u, { token: fcmToken("t1"), app: "com.aaiixz.arena", ver: "1".repeat(41) })).status).toBe(422);
    expect((await post(u, { token: fcmToken("t1"), app: "com.aaiixz.arena" })).status).toBe(200); // ver ไม่บังคับ
    for (let i = 2; i < 12; i++) await Push.registerFcm({ ...ctxOf(u), now: () => Date.now() + i * 1000 }, { token: fcmToken(`t${i}`), ...APP });
    const rows = await fcmRows(u);
    expect(rows).toHaveLength(Push.MAX_FCM_PER_USER);
    expect(rows.map((x) => x.token)).not.toContain(fcmToken("t0"));
    expect(rows.map((x) => x.token)).not.toContain(fcmToken("t1"));
    // v ล็อกอินบนเครื่องเดียวกัน (token เดิม) → token ย้ายไปเป็นของ v
    await Push.registerFcm({ ...ctxOf(v), now: () => Date.now() + 20_000 }, { token: fcmToken("t11"), app: "com.aaiixz.arena", ver: "1.5.0" });
    expect(await fcmRows(v)).toEqual([{ token: fcmToken("t11"), app: "com.aaiixz.arena", ver: "1.5.0" }]);
    expect(await fcmRows(u)).toHaveLength(Push.MAX_FCM_PER_USER - 1);
    // u ลบ token ของ v ไม่ได้ · v ลบของตัวเองได้
    expect((await post(u, { token: fcmToken("t11") }, "DELETE")).status).toBe(200);
    expect(await fcmRows(v)).toHaveLength(1);
    expect((await post(v, { token: fcmToken("t11") }, "DELETE")).status).toBe(200);
    expect(await fcmRows(v)).toHaveLength(0);
  });
});

describe("#call-push-fcm: สายเข้า", () => {
  it("แอป Android อย่างเดียว (ไม่มี VAPID): สายเข้า = FCM data ครบ · HIGH TTL 45s collapse call-<id> · JWT RS256 ถูกต้อง · ส่งรอบเดียว · ปฏิเสธ = call_end declined", async () => {
    const { a, b, room, stub, token } = await setup({ web: false, fcm: true });
    await env.DB.prepare("UPDATE profiles SET avatar_url = '/api/avatars/nok.png', avatar_mode = 'google' WHERE id = ?").bind(a).run();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "f1", video: true });
    const ringing = await ca.waitFor("call", (m) => m.action === "ringing");
    expect(ringing).toMatchObject({ push: true }); // ผู้โทรเห็น "ส่งแจ้งเตือนแล้ว" แม้มีแต่ FCM
    await fcmFor(stub, token, 1);
    const [m] = fcmOf(token);
    expect(m.url).toBe("https://fcm.googleapis.com/v1/projects/arena-test/messages:send");
    expect(m.auth).toBe("Bearer ya29.test-access");
    expect(m.message.android).toEqual({ priority: "HIGH", ttl: "45s", collapse_key: "call-f1" });
    const d = m.message.data;
    expect(Object.values(d).every((x) => typeof x === "string")).toBe(true);
    expect(d).toMatchObject({ t: "call", callId: "f1", room, kind: "video", url: `https://app.aaiixz.com/chat/c/${encodeURIComponent(room)}?answer=f1`, tag: "call-f1", hidden: "0" });
    expect(JSON.parse(d.caller)).toEqual({ id: a, name: "Nok", avatar: "https://app.aaiixz.com/api/avatars/nok.png" });
    expect(d).not.toHaveProperty("from"); // #call-fcm-reserved-key
    expect(d.title).toMatch(/^วิดีโอคอลเข้าจาก Nok/);
    const exp = Number(d.exp);
    expect(exp - Date.now()).toBeGreaterThan(40_000);
    expect(exp - Date.now()).toBeLessThanOrEqual(45_000);
    // access token: JWT RS256 จาก service account → oauth2.googleapis.com (ไม่ใช้ token_uri ใน JSON)
    expect(oauth).toHaveLength(1);
    expect(oauth[0].url).toBe("https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(oauth[0].body);
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const [h, c, sig] = form.get("assertion")!.split(".");
    expect(b64json(h)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(b64json(c)).toMatchObject({ iss: "fcm@arena-test.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token" });
    const raw = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (x) => x.charCodeAt(0));
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", SA.pub, raw, new TextEncoder().encode(`${h}.${c}`))).toBe(true);
    // รอบส่งซ้ำ 5 วิ (web push) = FCM ไม่ส่งซ้ำ (แอปดังเองจนถึง exp)
    await fastForward(stub, 5000);
    await runDurableObjectAlarm(stub);
    await until(async () => (await runDurableObjectAlarm(stub), (await outbox(stub)).every((j) => j.created_at > Date.now())));
    expect(fcmOf(token)).toHaveLength(1);
    // b กดปฏิเสธจากจอสายเข้าของแอป → call_end declined ไปทุกเครื่องของ b (collapse เดิม)
    const res = await SELF.fetch(`${ORIGIN}/api/calls/decline`, { method: "POST", headers: { ...(await headers(b)), "Content-Type": "application/json" }, body: JSON.stringify({ room, callId: "f1" }) });
    expect(await res.json()).toEqual({ ok: true });
    await ca.waitFor("call", (x) => x.action === "decline");
    await fcmFor(stub, token, 2);
    const end = fcmOf(token)[1].message;
    expect(end.data).toMatchObject({ t: "call_end", callId: "f1", reason: "declined", ended: "missed", tag: "call-f1" });
    expect(end.android).toMatchObject({ priority: "HIGH", collapse_key: "call-f1" });
    expect(oauth).toHaveLength(1); // access token cache
    ca.ws.close();
  });

  it("web push + FCM พร้อมกัน: รับสาย = call_end answered ทั้งสองทาง · ผู้โทรวาง = ended", async () => {
    const { a, b, room, dev, stub, token } = await setup({ fcm: true });
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "f2", video: false });
    await until(async () => (await outbox(stub)).some((j) => j.kind === "call"));
    await alarmFor(stub, dev, 1);
    await fcmFor(stub, token, 1);
    expect((await got(dev))[0]).toMatchObject({ kind: "call", tag: "call-f2" });
    expect(fcmOf(token)[0].message.data).toMatchObject({ t: "call", kind: "audio", callId: "f2" });
    const cb = await connect(b, room);
    cb.send({ t: "call", action: "accept", callId: "f2" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await alarmFor(stub, dev, 2);
    await fcmFor(stub, token, 2);
    expect((await got(dev)).at(-1)).toMatchObject({ kind: "call_end", ended: "answered" });
    expect(fcmOf(token)[1].message.data).toMatchObject({ t: "call_end", callId: "f2", reason: "answered" });
    cb.ws.close();
    // สายใหม่: ผู้โทรวางก่อนรับ → reason ended
    ca.send({ t: "call", action: "hangup", callId: "f2" });
    await until(async () => !(await runInDurableObject(stub, (_i, st) => st.storage.sql.exec("SELECT 1 FROM meta WHERE key = 'call'").toArray().length)));
    ca.send({ t: "call", action: "invite", callId: "f3", video: false });
    await fcmFor(stub, token, 3);
    ca.send({ t: "call", action: "hangup", callId: "f3" });
    await fcmFor(stub, token, 4);
    expect(fcmOf(token)[3].message.data).toMatchObject({ t: "call_end", callId: "f3", reason: "ended", ended: "missed" });
    ca.ws.close();
  });

  it("ไม่มี secret / secret ผิดรูป = ข้าม FCM เงียบ ๆ (web push เหมือนเดิม · ไม่ยิง Google)", async () => {
    const { b, room, dev, token } = await setup();
    await Push.registerFcm(ctxOf(b), { token, ...APP });
    expect(await Push.deliver({ ...env, ...VK } as Env, { users: [b], room, title: "Nok", body: "hi", url: "/c/x" })).toBe(1);
    expect(await Push.deliver({ ...env, ...VK, FCM_SERVICE_ACCOUNT: "{not json" } as Env, { users: [b], room, title: "Nok", body: "hi", url: "/c/x" })).toBe(1);
    expect(await Push.deliver({ ...env, ...VK, FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "p" }) } as Env, { users: [b], room, title: "Nok", body: "hi", url: "/c/x" })).toBe(1);
    expect(await got(dev)).toHaveLength(3);
    expect(fcmOf(token)).toHaveLength(0); // เฉพาะ token ของเทสต์นี้
    expect(oauth).toHaveLength(0);
  });
});

describe("#call-push-fcm: ข้อความ + token ตาย", () => {
  it("ข้อความ = ตาม notify-contract-v2 (room · mid · badge · ซ่อนข้อความ/ปิดแจ้งเตือน/ปิดเสียงห้องเท่า web push) · UNREGISTERED/token ผิด = ลบ · error อื่น = เก็บไว้", async () => {
    const { b, room, token } = await setup({ web: false, fcm: true });
    const E = { ...env, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    const msg = (extra: Partial<Push.PushJob> = {}) => Push.deliver(E, { users: [b], room, title: "Nok", body: "x".repeat(200), url: `/c/${encodeURIComponent(room)}`, urgent: true, ttl: 86400, mid: "m-1", ...extra });
    expect(await msg()).toBe(2); // ขอ access token 1 + ส่ง 1
    const [m] = fcmOf(token);
    expect(m.message.android).toEqual({ priority: "HIGH", ttl: "86400s", collapse_key: room });
    expect(m.message.data).toMatchObject({ t: "message", room, mid: "m-1", badge: "1", hidden: "0", tag: room, url: `https://app.aaiixz.com/chat/c/${encodeURIComponent(room)}` });
    expect(m.message.data.body.length).toBeLessThanOrEqual(Push.PRIVATE_SNIPPET + 1); // DM ตัดสั้นเท่า web push
    await Push.setPrefs(ctxOf(b), { hide_content: true });
    await msg();
    expect(fcmOf(token)[1].message.data).toMatchObject({ title: "AaiixZ Chat", body: "", hidden: "1" });
    await Push.setPrefs(ctxOf(b), { hide_content: false, msgs: false });
    expect(await msg()).toBe(0);
    await Push.setPrefs(ctxOf(b), { msgs: true });
    await Push.setMute(ctxOf(b), room, null);
    expect(await msg()).toBe(0);
    await Push.setMute(ctxOf(b), room, false);
    expect(fcmOf(token)).toHaveLength(2);
    // error อื่น (เช่น 500 / INVALID_ARGUMENT ที่ไม่ใช่ token) = ไม่ลบ
    fcmReply.set(token, () => Response.json({ error: { status: "INVALID_ARGUMENT", message: "Invalid value at 'message.data[0].value'" } }, { status: 400 }));
    await msg();
    fcmReply.set(token, () => new Response("busy", { status: 503 }));
    await msg();
    expect(await fcmRows(b)).toHaveLength(1);
    // UNREGISTERED (404) = ลบ
    fcmReply.set(token, () => Response.json({ error: { code: 404, status: "NOT_FOUND", message: "Requested entity was not found.", details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" }] } }, { status: 404 }));
    await msg();
    expect(await fcmRows(b)).toHaveLength(0);
    // INVALID_ARGUMENT ที่บอกว่า registration token ผิด = ลบ
    const t2 = fcmToken("dead2");
    await Push.registerFcm(ctxOf(b), { token: t2, ...APP });
    fcmReply.set(t2, () => Response.json({ error: { code: 400, status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } }, { status: 400 }));
    await msg();
    expect(await fcmRows(b)).toHaveLength(0);
    expect(oauth).toHaveLength(1); // access token cache ข้ามหลายรอบ
  });
});

// ═════════════════════ #notify-look (issue #281): คำแทนอิโมจี · คนส่ง · ชนิด ═════════════════════

describe("#notify-look", () => {
  const LOOK: Record<string, string[]> = {
    th: ["ข้อความเสียง 0:38", "ส่งรูป", "ส่งรูป 3 รูป", "ไฟล์ บิล $& มกรา.pdf", "สติกเกอร์ · หวัดดี", "ตำแหน่ง", "คอนแทค"],
    en: ["Voice message 0:38", "Sent a photo", "Sent 3 photos", "File บิล $& มกรา.pdf", "Sticker · ", "Location", "Contact"],
    "zh-Hans": ["语音消息 0:38", "发送了照片", "发送了 3 张照片", "文件 บิล $& มกรา.pdf", "贴图 · ", "位置", "联系人"],
    ko: ["음성 메시지 0:38", "사진을 보냈습니다", "사진 3장을 보냈습니다", "파일 บิล $& มกรา.pdf", "스티커 · ", "위치", "연락처"],
    lo: ["ຂໍ້ຄວາມສຽງ 0:38", "ສົ່ງຮູບ", "ສົ່ງຮູບ 3 ຮູບ", "ໄຟລ໌ บิล $& มกรา.pdf", "ສະຕິກເກີ · ສະບາຍດີ", "ຕຳແໜ່ງ", "ຄອນແທັກ"],
    vi: ["Tin nhắn thoại 0:38", "Đã gửi ảnh", "Đã gửi 3 ảnh", "Tệp บิล $& มกรา.pdf", "Nhãn dán · ", "Vị trí", "Liên hệ"],
  };
  const CONTENT = ["🎤 0:38", "📷", "📷 3", "📎 บิล $& มกรา.pdf", Push.stickerPush("stk-3d-everyday-hello"), "📍", "👤 คอนแทค"];
  const PTYPE = ["voice", "photo", "photo", "file", "sticker", "location", "text"];
  const bytes = (o: unknown) => new TextEncoder().encode(JSON.stringify(o)).length;
  const long = "ก".repeat(60);

  it("ทุกชนิด × 6 ภาษา: คำแทนอิโมจี · sender/room_name/ptype · icon ของ web push · data ≤ 4 KB · ซ่อนเนื้อหา = ไม่มีข้อมูลคนส่ง", async () => {
    const { a, b, room, dev, token } = await setup({ fcm: true });
    const E = { ...env, ...VK, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    const from = { id: a, name: "ก".repeat(40), avatar: "/chat/m/a/tok?v=2" };
    const send = (content: string) => Push.deliver(E, { users: [b], room, title: `${from.name} · ${long}`, ...Push.messagePush(content), from, roomName: long, url: `/c/${encodeURIComponent(room)}`, urgent: true, ttl: 60, mid: "m" });
    for (const [l, words] of Object.entries(LOOK)) {
      await env.DB.prepare("UPDATE profiles SET ui_locale = ? WHERE id = ?").bind(l, b).run();
      for (const [i, c] of CONTENT.entries()) {
        fcmSent = [];
        sent = [];
        await send(c);
        const d = fcmOf(token)[0].message.data;
        expect(d.body.startsWith(words[i]), `${l} ${c} → ${d.body}`).toBe(true);
        expect(d.body).not.toMatch(/[🎤📷📎📍🙂👤]/u);
        expect(d).toMatchObject({ t: "message", ptype: PTYPE[i], room_name: long });
        expect(JSON.parse(d.sender)).toEqual({ id: a, name: from.name, avatar: "https://app.aaiixz.com/chat/m/a/tok?v=2" });
        expect(bytes(d)).toBeLessThanOrEqual(4096);
        expect((await got(dev))[0]).toMatchObject({ body: d.body, icon: "/chat/m/a/tok?v=2" });
      }
    }
    fcmSent = [];
    sent = [];
    await Push.setPrefs(ctxOf(b), { hide_content: true });
    for (const c of CONTENT) await send(c);
    for (const { message } of fcmOf(token)) {
      expect(message.data).toMatchObject({ title: "AaiixZ Chat", body: "", hidden: "1" });
      for (const k of ["sender", "room_name", "ptype"]) expect(message.data).not.toHaveProperty(k);
    }
    for (const p of await got(dev)) expect(p).not.toHaveProperty("icon");
  });

  it("อิโมจีที่คนพิมพ์เอง = ตามที่พิมพ์ + ptype text · รูปใช้ตามที่เจ้าตัวเลือก (ตัวอักษร = ไม่ส่งรูป Google) · DM ไม่มี room_name · กลุ่มมี", async () => {
    const { a, room, stub, token } = await setup({ web: false, fcm: true });
    const avatar = (mode: string) => env.DB.prepare("UPDATE profiles SET avatar_url = 'https://lh3.googleusercontent.com/a/x', avatar_mode = ? WHERE id = ?").bind(mode, a).run();
    const push = async (content: string, n: number) => {
      await stub.sendMessage(room, a, { content });
      await until(async () => (await outbox(stub)).some((j) => j.kind === "msg"));
      await fastForward(stub, 0);
      await fcmFor(stub, token, n);
      return fcmOf(token)[n - 1].message.data;
    };
    await avatar("letter");
    const d = await push("📷 2", 1);
    expect(d).toMatchObject({ body: "📷 2", ptype: "text", title: "Nok" });
    expect(JSON.parse(d.sender)).toEqual({ id: a, name: "Nok", avatar: null });
    expect(d).not.toHaveProperty("room_name");
    await avatar("google");
    await env.DB.prepare("UPDATE dm_threads SET is_group = 1, pair_key = NULL, name = 'ทีม' WHERE id = ?").bind(room.slice(3)).run();
    const g = await push("หวัดดี", 2);
    expect(g).toMatchObject({ body: "หวัดดี", ptype: "text", room_name: "ทีม", title: "Nok · ทีม" });
    expect(JSON.parse(g.sender).avatar).toBe("https://lh3.googleusercontent.com/a/x");
  });

  it("แจ้งเตือนระบบของแอดมิน: หัวข้อไม่มีอิโมจี · ptype alert · ไม่มีข้อมูลคนส่ง", async () => {
    const admin = await mkUser({ admin: true });
    const token = fcmToken("alert");
    await Push.registerFcm(ctxOf(admin), { token, ...APP });
    const now = Date.now();
    await env.DB.prepare("INSERT INTO client_errors (at, day, area, code, user_hash) VALUES (?, ?, 'call', 'no_call', 'h')").bind(now, new Date(now).toISOString().slice(0, 10)).run();
    expect(await maybeAlert({ ...ctxOf(admin), env: { ...env, FCM_SERVICE_ACCOUNT: SA.json } as Env }, "call", "no_call", undefined, { threshold: 0 })).toBe("opened");
    const d = fcmOf(token)[0].message.data;
    expect(d).toMatchObject({ title: "AaiixZ Chat error", ptype: "alert", url: "https://app.aaiixz.com/chat/admin" });
    expect(d).not.toHaveProperty("sender");
  });

  it("รูปที่ไม่ใช่ https/path ของเรา หรือยาวผิดปกติ = ไม่ส่งรูป", async () => {
    const { a, b, room, token } = await setup({ web: false, fcm: true });
    const E = { ...env, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    for (const avatar of ["http://x.test/a.png", "//x.test/a.png", "javascript:1", `https://x.test/${"a".repeat(400)}`]) await Push.deliver(E, { users: [b], room, title: "t", body: "b", url: "/", from: { id: a, name: "Nok", avatar } });
    expect(fcmOf(token).map((m) => JSON.parse(m.message.data.sender).avatar)).toEqual([null, null, null, null]);
  });
});

// ═════════════════════ #call-push-fcm: ปุ่มทดสอบสายเข้า (โทรหาตัวเองใน 10 วิ) ═════════════════════

describe("#call-push-fcm: ทดสอบสายเข้า", () => {
  it("POST test-call → รอ 10 วิ → สายทดสอบทุกเครื่องของตัวเอง (web + FCM · test:true) · ผลส่งถึงกี่เครื่อง · รับ/ปฏิเสธ/45 วิ = call_end · ≤ 3 ครั้ง/10 นาที · ใช้โทรหาคนอื่นไม่ได้", async () => {
    const { a, b, dev, token } = await setup({ fcm: true });
    const E = { ...env, ...VK, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    const hub = track(env.USER_HUB.get(env.USER_HUB.idFromName(b)));
    await runInDurableObject(hub, (inst) => {
      const x = inst as unknown as { env: Env };
      x.env = { ...x.env, ...VK, FCM_SERVICE_ACCOUNT: SA.json };
    });
    const due = (id: string, back: number) =>
      runInDurableObject(hub, (_i, state) => state.storage.sql.exec("UPDATE test_calls SET ring_at = ? WHERE id = ?", Date.now() - back, id));

    // ① เริ่ม: รอ 10 วิ ยังไม่ส่ง
    const s1 = await TestCall.startTestCall(makeCtx(E, b));
    expect(s1).toMatchObject({ state: "waiting", devices: 0, sent: 0, registered: 2, remaining: 2 });
    expect(s1.ring_at - Date.now()).toBeGreaterThan(8_000);
    expect(s1.end_at - s1.ring_at).toBe(45_000);
    // ดูเฉพาะเครื่องของ b ในเทสต์นี้ (alarm ของ DO จากเทสต์ก่อนหน้าอาจส่ง push เข้า `sent` รวมหลัง beforeEach ได้ ตอนเครื่อง CI ช้า)
    expect(await got(dev)).toHaveLength(0);
    expect(fcmOf(token)).toHaveLength(0);
    // ② ถึงเวลา → ดังทุกเครื่อง (payload เหมือนสายจริง + test)
    await due(s1.id, 0);
    await runDurableObjectAlarm(hub);
    const [w] = await got(dev);
    expect(w).toMatchObject({ kind: "call", test: true, tag: `call-${s1.id}`, call: { room: TestCall.TEST_CALL_ROOM, id: s1.id }, url: `/chat/settings/notifications?testcall=${s1.id}` });
    expect(String(w.title)).toBe("สายเข้าจาก ทดสอบสายเข้า");
    const [f] = fcmOf(token);
    expect(f.message.android).toEqual({ priority: "HIGH", ttl: "45s", collapse_key: `call-${s1.id}` });
    expect(f.message.data).toMatchObject({ t: "call", test: "true", callId: s1.id, room: TestCall.TEST_CALL_ROOM, kind: "audio", url: `https://app.aaiixz.com/chat/settings/notifications?testcall=${s1.id}` });
    expect(JSON.parse(f.message.data.caller)).toEqual({ id: "test", name: "ทดสอบสายเข้า", avatar: null });
    expect(f.message.data).not.toHaveProperty("from"); // #call-fcm-reserved-key
    expect(Number(f.message.data.exp)).toBe((await TestCall.testCallStatus(makeCtx(E, b), s1.id))!.end_at);
    expect(await TestCall.testCallStatus(makeCtx(E, b), s1.id)).toMatchObject({ state: "ringing", devices: 2, sent: 2, web: 1, fcm: 1 });
    // ③ กดรับ (เปิดหน้าผล) → call_end answered ทุกเครื่อง
    expect(await TestCall.endTestCall(makeCtx(E, b), s1.id, "answered")).toMatchObject({ state: "ended", ended: "answered", sent: 2 });
    expect((await got(dev)).at(-1)).toMatchObject({ kind: "call_end", ended: "answered", tag: `call-${s1.id}`, test: true });
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call_end", callId: s1.id, reason: "answered", test: "true" });
    // คนอื่นเห็น/จบสายทดสอบของ b ไม่ได้ (hub แยกต่อคน · ไม่มีช่องระบุผู้รับ)
    expect(await TestCall.testCallStatus(makeCtx(E, a), s1.id)).toBeNull();
    await expect(TestCall.endTestCall(makeCtx(E, a), s1.id, "answered")).rejects.toEqual(code("not_found"));

    // ④ ปฏิเสธจากแจ้งเตือน (SW เรียก /api/calls/decline room push-test) → declined
    const s2 = await TestCall.startTestCall(makeCtx(E, b));
    await due(s2.id, 0);
    await runDurableObjectAlarm(hub);
    const res = await SELF.fetch(`${ORIGIN}/api/calls/decline`, { method: "POST", headers: { ...(await headers(b)), "Content-Type": "application/json" }, body: JSON.stringify({ room: TestCall.TEST_CALL_ROOM, callId: s2.id }) });
    expect(await res.json()).toEqual({ ok: true });
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call_end", callId: s2.id, reason: "declined" });

    // ⑤ ไม่มีใครรับครบ 45 วิ → call_end timeout
    const s3 = await TestCall.startTestCall(makeCtx(E, b));
    expect(s3.remaining).toBe(0);
    await due(s3.id, 0);
    await runDurableObjectAlarm(hub);
    await due(s3.id, 46_000);
    await runDurableObjectAlarm(hub);
    expect(await TestCall.testCallStatus(makeCtx(E, b), null)).toMatchObject({ id: s3.id, state: "ended", ended: "timeout" });
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call_end", callId: s3.id, reason: "timeout", ended: "missed" });
    expect((await got(dev)).at(-1)).toMatchObject({ kind: "call_end", ended: "missed", tag: `call-${s3.id}` });

    // ⑥ ครั้งที่ 4 ใน 10 นาที = 429
    await expect(TestCall.startTestCall(makeCtx(E, b))).rejects.toEqual(code("rate_limited"));
  });

  it("ไม่มีเครื่อง / ปิดแจ้งเตือนสาย / ไม่ได้ตั้งค่า push = แจ้งเหตุผล · route ต้องล็อกอิน", async () => {
    const u = await mkUser();
    const E = { ...env, ...VK } as Env;
    await expect(TestCall.startTestCall(makeCtx(E, u))).rejects.toEqual(code("no_devices"));
    await Push.registerFcm(ctxOf(u), { token: fcmToken("only-fcm"), ...APP });
    await expect(TestCall.startTestCall(makeCtx(E, u))).rejects.toEqual(code("no_devices")); // มีแต่ FCM แต่ยังไม่ใส่ secret FCM
    await Push.subscribe(ctxOf(u), await device());
    await Push.setPrefs(ctxOf(u), { calls: false });
    await expect(TestCall.startTestCall(makeCtx(E, u))).rejects.toEqual(code("calls_off"));
    await expect(TestCall.startTestCall(ctxOf(u))).rejects.toEqual(code("push_disabled"));
    expect((await SELF.fetch(`${ORIGIN}/api/push/test-call`, { method: "POST", headers: { Origin: ORIGIN } })).status).toBe(401);
    expect((await SELF.fetch(`${ORIGIN}/api/push/test-call`, { method: "POST", headers: await headers(u) })).status).toBe(422);
  });
});

// ═════════════════════ #call-push-fcm เพิ่ม 2: บันทึกผลทดสอบ + สรุปแอดมิน ═════════════════════

describe("#call-push-fcm: ผลทดสอบสายเข้า", () => {
  it("POST test-call/result: เฉพาะสายทดสอบของตัวเอง · ตรวจฟิลด์ · ส่งซ้ำ = อัปเดต · ไม่เก็บฟิลด์อื่น · แอดมินสรุปตามรุ่น/Android · เกิน 90 วันลบ", async () => {
    const { a, b } = await setup({ fcm: true });
    const E = { ...env, ...VK, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    const call = await TestCall.startTestCall(makeCtx(E, b));
    const anon = (body: unknown) => SELF.fetch(`${ORIGIN}/api/push/test-call/result`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const post = async (uid: string, body: unknown) =>
      SELF.fetch(`${ORIGIN}/api/push/test-call/result`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await anon({ callId: call.id })).status).toBe(401);
    // ① ถึงเครื่อง (ยังไม่ตอบว่าดังไหม) + ฟิลด์ที่ไม่ได้ขอ (เบอร์/IMEI/ตำแหน่ง) ไม่ถูกเก็บ
    const first = { callId: call.id, model: "Samsung SM-A546E", android: "14", appVer: "1.4.0", perms: { notify: true, fullscreen: false, battery: false, ringtone: true }, delivered: call.ring_at + 1800, firstRun: true, phone: "0812345678", imei: "35-209900-176148-1", lat: 13.7 };
    const r1 = await post(b, first);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true });
    // ② ส่งซ้ำ: ผู้ใช้ตอบว่าดัง
    expect((await post(b, { callId: call.id, rang: true })).status).toBe(200);
    const row = await env.DB.prepare("SELECT * FROM test_call_results WHERE call_id = ?").bind(call.id).first<Record<string, unknown>>();
    expect(row).toMatchObject({ user_id: b, model: "Samsung SM-A546E", android: "14", app_ver: "1.4.0", perm_notify: 1, perm_fullscreen: 0, perm_battery: 0, perm_ringtone: 1, latency_ms: 1800, rang: 1, first_run: 1 });
    expect(JSON.stringify(row)).not.toMatch(/0812345678|35-209900|13\.7/);
    // #thai-midnight-stats ทาง ก: เก็บแค่วัน (เที่ยงคืนไทย) · delivered_at = NULL · latency_ms คำนวณจากเวลาจริงก่อนปัด (1800 ด้านบน)
    const thMid = (t: number) => Math.floor((t + 7 * 3600_000) / 86_400_000) * 86_400_000 - 7 * 3600_000;
    expect(row!.delivered_at).toBeNull();
    expect(row!.ring_at).toBe(thMid(call.ring_at));
    for (const k of ["ring_at", "created_at", "updated_at"]) expect(thMid(row![k] as number)).toBe(row![k]);
    expect(Object.keys(row!)).not.toEqual(expect.arrayContaining(["phone"]));
    // ③ คนอื่นส่งผลให้สายทดสอบของ b ไม่ได้ · callId ผิดรูป · ฟิลด์ผิด
    expect((await post(a, { callId: call.id, rang: false })).status).toBe(404);
    expect((await post(b, { callId: "c-123" })).status).toBe(422);
    expect((await post(b, { callId: call.id, rang: "yes" })).status).toBe(422);
    expect((await post(b, { callId: call.id, model: "x".repeat(81) })).status).toBe(422);
    expect((await post(b, { callId: call.id, delivered: call.ring_at + 2 * 3600_000 })).status).toBe(422);
    // ④ อีกเครื่อง/อีกรุ่น: ไม่ดัง แบตเตอรี่ไม่ผ่าน
    const call2 = await TestCall.startTestCall(makeCtx(E, b));
    await post(b, { callId: call2.id, model: "Samsung SM-A546E", android: "14", perms: { notify: true, fullscreen: true, battery: false, ringtone: true }, delivered: call2.ring_at + 4200, rang: false });
    const call3 = await TestCall.startTestCall(makeCtx(E, b));
    await post(b, { callId: call3.id, model: "Xiaomi 2201117TG", android: "13", perms: { notify: false }, firstRun: false });
    // ⑤ แอดมินเท่านั้น · สรุป
    await expect(TestCallResults.testCallSummary(ctxOf(b))).rejects.toBeTruthy();
    const admin = await mkUser({ admin: true });
    const sum = await TestCallResults.testCallSummary(ctxOf(admin));
    const all = sum.find((x) => x.model === "*")!;
    expect(all.tests).toBeGreaterThanOrEqual(3);
    const sam = sum.find((x) => x.model === "Samsung SM-A546E" && x.android === "14")!;
    expect(sam).toMatchObject({ tests: 2, answered: 2, rangPct: 50, topFail: { perm: "battery", n: 2 }, avgLatencyMs: 3000 });
    expect(sum.find((x) => x.model === "Xiaomi 2201117TG")).toMatchObject({ tests: 1, rangPct: null, topFail: { perm: "notify", n: 1 }, avgLatencyMs: null });
    // ⑥ cron: เกิน 90 วัน = ลบ
    await env.DB.prepare("UPDATE test_call_results SET created_at = ? WHERE call_id = ?").bind(Date.now() - 91 * 86_400_000, call3.id).run();
    await TestCallResults.cleanupTestCallResults(ctxOf(null));
    expect(await env.DB.prepare("SELECT count(*) AS n FROM test_call_results WHERE call_id = ?").bind(call3.id).first<{ n: number }>()).toEqual({ n: 0 });
  });
});

// ═════════════════════ #push-skip-reason: ผลการตัดสินใจ push สายล่าสุดต่อคนรับ (ไม่เปลี่ยนพฤติกรรมการส่ง) ═════════════════════

describe("#push-skip-reason: lastCallPush", () => {
  const last = (uid: string) => Push.pushStatus(ctxOf(uid)).then((s) => s.lastCallPush);

  it("คนรับเปิดห้องอยู่ + มีแอป Android (#call-push-always) = ยังส่ง FCM · ผล sent พร้อม here · ไม่ส่ง web push · ไม่เก็บ token/ชื่อคนโทร", async () => {
    const { a, b, room, dev, stub, token } = await setup({ fcm: true });
    expect(await last(b)).toBeNull();
    const cb = await connect(b, room);
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "sk1", video: false });
    const r = await ca.waitFor("call", (m) => m.action === "ringing");
    expect(r).toMatchObject({ here: true, push: true });
    expect(await last(b)).toMatchObject({ callId: "sk1", result: "queued", here: true });
    await fcmFor(stub, token, 1);
    expect(fcmOf(token)[0].message.data).toMatchObject({ t: "call", callId: "sk1" });
    await until(async () => (await last(b))?.result === "sent");
    const l = await last(b);
    expect(l).toMatchObject({ callId: "sk1", result: "sent", here: true, devicesOk: 1 });
    expect(Math.abs(l!.at - Date.now())).toBeLessThan(10_000);
    expect(await got(dev)).toHaveLength(0); // web push ไม่ส่ง (หน้าเปิดอยู่เด้งเองแล้ว)
    const row = JSON.stringify(await env.DB.prepare("SELECT * FROM call_push_last WHERE user_id = ?").bind(b).first());
    expect(row).not.toContain(a);
    expect(row).not.toContain("Nok");
    expect(row).not.toContain("APA91b");
    // รับจากหน้าแชท → call_end (callId เดิม) ถึงแอป Android ให้หยุดดัง
    cb.send({ t: "call", action: "accept", callId: "sk1" });
    await ca.waitFor("call", (m) => m.action === "accept");
    await fcmFor(stub, token, 2);
    expect(fcmOf(token)[1].message.data).toMatchObject({ t: "call_end", callId: "sk1", reason: "answered" });
    ca.ws.close();
    cb.ws.close();
  });

  it("คนรับเปิดห้องอยู่ แต่มีแค่ web push (ไม่มีแอป Android) = skip-open-page เหมือนเดิม", async () => {
    const { a, b, room, stub } = await setup();
    const cb = await connect(b, room);
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "sk1w", video: false });
    expect(await ca.waitFor("call", (m) => m.action === "ringing")).toMatchObject({ push: false });
    expect((await outbox(stub)).filter((j) => j.kind === "call")).toHaveLength(0);
    expect(await last(b)).toMatchObject({ callId: "sk1w", result: "skip-open-page", here: true, devicesOk: 0 });
    ca.ws.close();
    cb.ws.close();
  });

  it("คนรับมีแท็บแอปอื่นเห็นอยู่ (UserHub) + แอป Android = ยังส่ง FCM · ผล sent พร้อม hubs", async () => {
    const { a, b, room, stub, token } = await setup({ fcm: true });
    const res = await SELF.fetch(`${ORIGIN}/api/hub`, { headers: { ...(await headers(b)), Upgrade: "websocket" } });
    const hubWs = res.webSocket!;
    hubWs.accept();
    await new Promise((r) => setTimeout(r, 100));
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "sk2", video: false });
    await ca.waitFor("call", (m) => m.action === "ringing");
    expect(await last(b)).toMatchObject({ callId: "sk2", result: "queued", here: false, hubs: 1 });
    await fcmFor(stub, token, 1);
    await until(async () => (await last(b))?.result === "sent");
    expect(await last(b)).toMatchObject({ callId: "sk2", result: "sent", here: false, hubs: 1, devicesOk: 1 });
    hubWs.close();
    ca.ws.close();
  });

  it("ไม่มีหน้าเปิด = queued → sent (devicesOk) หลังส่งรอบแรก · FCM ส่งไม่ผ่าน = fail-<รหัส>", async () => {
    const { a, b, room, stub, token } = await setup({ web: false, fcm: true });
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "sk3", video: false });
    await ca.waitFor("call", (m) => m.action === "ringing");
    expect(await last(b)).toMatchObject({ callId: "sk3", result: "queued", here: false, hubs: 0 });
    await fcmFor(stub, token, 1);
    await until(async () => (await last(b))?.result === "sent");
    expect(await last(b)).toMatchObject({ callId: "sk3", result: "sent", devicesOk: 1 });
    ca.send({ t: "call", action: "hangup", callId: "sk3" });
    await until(async () => !(await outbox(stub)).some((j) => j.kind === "call"));
    await runDurableObjectAlarm(stub);
    fcmReply.set(token, () => Response.json({ error: { code: 403, status: "PERMISSION_DENIED", message: "x", details: [{ errorCode: "SENDER_ID_MISMATCH" }] } }, { status: 403 }));
    ca.send({ t: "call", action: "invite", callId: "sk4", video: false });
    await ca.waitFor("call", (m) => m.action === "ringing" && m.callId === "sk4");
    await fcmFor(stub, token, 3);
    await until(async () => (await last(b))?.result.startsWith("fail-") ?? false);
    expect(await last(b)).toMatchObject({ callId: "sk4", result: "fail-SENDER_ID_MISMATCH", devicesOk: 0 });
    ca.ws.close();
  });

  it("ไม่มีเครื่องลงทะเบียน = skip-no-device · บัญชีอื่นอ่านไม่ได้ (GET /api/push คืนของตัวเองเท่านั้น)", async () => {
    const { a, b, room } = await setup({ web: false, fcm: false });
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "sk5", video: false });
    await ca.waitFor("call", (m) => m.action === "ringing");
    expect(await last(b)).toMatchObject({ callId: "sk5", result: "skip-no-device" });
    expect(await last(a)).toBeNull();
    const r = await SELF.fetch(`${ORIGIN}/api/push`, { headers: await headers(a) });
    expect(((await r.json()) as { lastCallPush: unknown }).lastCallPush).toBeNull();
    const rb = await SELF.fetch(`${ORIGIN}/api/push`, { headers: await headers(b) });
    expect(((await rb.json()) as { lastCallPush: { callId: string } }).lastCallPush.callId).toBe("sk5");
    ca.ws.close();
  });
});

// ═════════════════════ #call-decline-path: ปุ่มปฏิเสธของแอป Android (POST /api/call/decline {callId}) ═════════════════════

describe("#call-decline-path: แอป Android ปฏิเสธสาย", () => {
  const SHELL = "https://app.aaiixz.com";
  /** รูปเดียวกับที่ arena-calls ChatApi.decline ส่งจริง: cookie session ของ WebView + origin shell + JSON · ไม่มี x-csrf-token */
  async function appDecline(uid: string | null, callId: unknown) {
    const h: Record<string, string> = { Origin: SHELL, "content-type": "application/json" };
    if (uid) h.Cookie = `__Host-eh_sid=${(await createSession(ctxOf(uid), uid)).token}`;
    return SELF.fetch(`${ORIGIN}/api/call/decline`, { method: "POST", headers: h, body: JSON.stringify({ callId }) });
  }

  it("callId อย่างเดียว ไม่มี csrf → 200 ok:true · ผู้โทรได้ decline · ทุกเครื่องได้ call_end declined · คนอื่นปฏิเสธแทนไม่ได้ · ไม่มี session = 401", async () => {
    const { a, b, room, dev, stub, token } = await setup({ fcm: true });
    const c = await mkUser();
    const ca = await connect(a, room);
    ca.send({ t: "call", action: "invite", callId: "dp1", video: false });
    await ca.waitFor("call", (m) => m.action === "ringing");
    await alarmFor(stub, dev, 1);
    await fcmFor(stub, token, 1);

    // ไม่มี session = 401 · คนอื่น (ไม่ใช่ผู้ถูกเรียก) / ผู้โทรเอง = ok:false ไม่ใช่ 500 · callId ว่าง/ไม่มีจริง = ok:false
    expect((await appDecline(null, "dp1")).status).toBe(401);
    for (const [u, id] of [[c, "dp1"], [a, "dp1"], [b, ""], [b, "nope"], [b, 42]] as const) {
      const r = await appDecline(u, id);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ ok: false });
    }
    expect(ca.msgs.some((m) => m.t === "call" && (m as { action?: string }).action === "decline")).toBe(false);

    // ผู้ถูกเรียกกดปฏิเสธในแอป → ok:true
    const r = await appDecline(b, "dp1");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    await ca.waitFor("call", (x) => x.action === "decline");
    await alarmFor(stub, dev, 2);
    await fcmFor(stub, token, 2);
    expect((await got(dev)).at(-1)).toMatchObject({ kind: "call_end", tag: "call-dp1" });
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call_end", callId: "dp1", reason: "declined" });
    // กดซ้ำหลังจบ = ok:false (call_invites ถูกลบแล้ว)
    expect(await (await appDecline(b, "dp1")).json()).toEqual({ ok: false });
    ca.ws.close();
  });

  it("Origin อื่น (ไม่ใช่ shell) + ไม่มี csrf = ถูกปฏิเสธ · route เดิม /api/calls/decline ยังต้องมี room + csrf", async () => {
    const { b } = await setup({ fcm: true });
    const s = await createSession(ctxOf(b), b);
    const evil = await SELF.fetch(`${ORIGIN}/api/call/decline`, { method: "POST", headers: { Origin: "https://evil.example", Cookie: `__Host-eh_sid=${s.token}`, "content-type": "application/json" }, body: JSON.stringify({ callId: "x" }) });
    expect(evil.status).toBe(403);
    const old = await SELF.fetch(`${ORIGIN}/api/calls/decline`, { method: "POST", headers: { Origin: SHELL, Cookie: `__Host-eh_sid=${s.token}`, "content-type": "application/json" }, body: JSON.stringify({ room: "dm:x", callId: "x" }) });
    expect(old.status).toBe(403); // ไม่อยู่ใน SHELL_CORS = ต้องมี x-csrf-token เหมือนเดิม
  });

  it("callId ของสายทดสอบ = จบสายทดสอบแบบ declined (call_end declined ทุกเครื่อง)", async () => {
    const { b, token } = await setup({ fcm: true });
    const E = { ...env, ...VK, FCM_SERVICE_ACCOUNT: SA.json } as Env;
    const hub = track(env.USER_HUB.get(env.USER_HUB.idFromName(b)));
    await runInDurableObject(hub, (inst) => {
      const x = inst as unknown as { env: Env };
      x.env = { ...x.env, ...VK, FCM_SERVICE_ACCOUNT: SA.json };
    });
    const s1 = await TestCall.startTestCall(makeCtx(E, b));
    await runInDurableObject(hub, (_i, state) => state.storage.sql.exec("UPDATE test_calls SET ring_at = ? WHERE id = ?", Date.now(), s1.id));
    await runDurableObjectAlarm(hub);
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call", test: "true", callId: s1.id });
    const r = await appDecline(b, s1.id);
    expect(await r.json()).toEqual({ ok: true });
    expect(await TestCall.testCallStatus(makeCtx(E, b), s1.id)).toMatchObject({ state: "ended", ended: "declined" });
    expect(fcmOf(token).at(-1)!.message.data).toMatchObject({ t: "call_end", callId: s1.id, reason: "declined", test: "true" });
  });
});

// #call-fcm-reserved-key: ไฟล์นี้ส่ง FCM ครบทุกแบบ (ตรวจ key สงวนใน afterEach ทุกเทสต์) — ยืนยันว่าครอบคลุมจริง (อยู่ท้ายไฟล์)
describe("#call-fcm-reserved-key: ครอบคลุม FCM ทุกแบบ", () => {
  it("ข้อความ · สาย · call_end · สายทดสอบ ถูกส่ง (และตรวจ key สงวนแล้ว) ในไฟล์นี้", () => {
    expect([...kindsSeen]).toEqual(expect.arrayContaining(["message", "call", "call_end", "call+test"]));
  });
});

describe("#msg-react: push เฉพาะเจ้าของข้อความ", () => {
  const due = (stub: DurableObjectStub) => runInDurableObject(stub, (_i, st) => st.storage.sql.exec("UPDATE reactions SET notify_at = 1 WHERE notify_at IS NOT NULL").rowsWritten);
  const waiting = (stub: DurableObjectStub) => runInDurableObject(stub, (_i, st) => st.storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM reactions WHERE notify_at IS NOT NULL").one().n);
  const flush = async (stub: DurableObjectStub) => {
    await due(stub);
    await runDurableObjectAlarm(stub);
    await until(async () => (await runDurableObjectAlarm(stub), (await waiting(stub)) === 0));
  };
  it("รวมหลายคนเป็นอันเดียว · ไม่แจ้งซ้ำเมื่อเปลี่ยนอีโมจิ · เว้นช่วง · เลขบนไอคอนไม่เพิ่ม · topic แยกจากข้อความ · ของตัวเอง/เอาออก = ไม่แจ้ง", async () => {
    const { a, b, room, dev, stub, token } = await setup({ fcm: true });
    const c = await mkUser({ name: "Som" });
    await env.DB.prepare("INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, 0)").bind(room.slice(3), c).run();
    const m = await stub.sendMessage(room, b, { content: "hi" });
    await env.DB.prepare("INSERT OR REPLACE INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)").bind(b, room, Date.now() + 1000).run();
    sent = [];
    await stub.react(room, b, m.id, "🙏");
    expect(await waiting(stub)).toBe(0);
    await stub.react(room, a, m.id, "👍");
    await stub.react(room, a, m.id, null);
    expect(await waiting(stub)).toBe(0);
    await stub.react(room, c, m.id, "❤️");
    await stub.react(room, a, m.id, "👍");
    await flush(stub);
    const p = await got(dev);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ body: "Nok และอีก 1 คนกดอีโมจิให้ข้อความของคุณ", mid: `react-${m.id}`, badge: 0, kind: "message", room });
    // push ของข้อความ "hi" อาจมาถึงหลังล้าง sent (คนละเครื่อง) → หาอันของอีโมจิ ไม่ยึดลำดับ
    expect(sent.map((x) => x.headers.get("topic"))).toContain(`react${m.id.replace(/-/g, "")}`.slice(0, 32));
    expect(fcmSent.filter((x) => x.message.token === token && x.message.data.mid === `react-${m.id}`)).toHaveLength(1);
    await stub.react(room, a, m.id, "😂");
    expect(await waiting(stub)).toBe(0);
    await stub.react(room, a, m.id, null);
    await stub.react(room, a, m.id, "😂");
    const at = await runInDurableObject(stub, (_i, st) => st.storage.sql.exec<{ t: number }>("SELECT notify_at AS t FROM reactions WHERE user_id = ?", a).one().t);
    expect(at - Date.now()).toBeGreaterThan(50_000);
    await flush(stub);
    expect((await got(dev))[1].body).toBe("Nok กด 😂 ให้ข้อความของคุณ");
  });

  it("ปิดเสียงห้อง · เปิดห้องอยู่ · บล็อก = ไม่แจ้ง · ผู้เยาว์ไม่ได้แจ้งจากคนแปลกหน้าในห้องเซิร์ฟเวอร์", async () => {
    const { a, b, room, stub } = await setup();
    const m = await stub.sendMessage(room, b, { content: "hi" });
    sent = [];
    await Push.setMute(ctxOf(b), room, null);
    await stub.react(room, a, m.id, "👍");
    await flush(stub);
    await Push.setMute(ctxOf(b), room, false);
    const live = await connect(b, room);
    await stub.react(room, a, m.id, null);
    await stub.react(room, a, m.id, "👍");
    await flush(stub);
    live.ws.close();
    expect(sent).toEqual([]);
    const from = (r: string, owner: string, ids: string[]) => Push.reactionNotifiers(env.DB, r, owner, ids).then((x) => [...x.keys()]);
    expect(await from(room, b, [a])).toEqual([a]);
    await env.DB.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").bind(b, a).run();
    expect(await from(room, b, [a])).toEqual([]);
    const [o, teen, pal] = [await mkUser(), await mkUser({ birth: "2012-01-01", zone: "vn" }), await mkUser()];
    const server = await S.createServer(ctxOf(o), { name: "Teen", country_zone: "vn", is_discoverable: true });
    for (const x of [teen, pal]) await S.joinDiscoverableServer(ctxOf(x), server);
    const ch = `channel:${(await S.listChannels(ctxOf(o), server))[0].id}`;
    const [x, y] = [teen, pal].sort();
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
    expect(await from(ch, teen, [o, pal])).toEqual([pal]);
    expect((await from(ch, o, [teen, pal])).sort()).toEqual([teen, pal].sort());
  });
});
