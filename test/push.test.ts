/** #esport-discordlike PR-A: Web Push — เข้ารหัส RFC 8291 · VAPID · ผู้รับ · ปิดเสียง · ซ่อนข้อความ · 404/410 · ไม่มีคีย์ = ปิด */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { allowedEndpoint, b64u, encryptPayload, vapidAuth } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { startDm } from "../src/server/services/dm";
import { createServer, listChannels } from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const bs = (u: Uint8Array) => u as unknown as BufferSource;
const code = (c: string) => expect.objectContaining({ code: c });

async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}

async function vapidKeys() {
  const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", k.privateKey)) as JsonWebKey;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", k.publicKey)) as ArrayBuffer);
  return { publicKey: b64u.enc(pub), privateKey: jwk.d!, subject: "mailto:test@example.com", verifyKey: k.publicKey };
}

/** อุปกรณ์จำลอง (ฝั่งเบราว์เซอร์): คู่คีย์ ECDH + auth + ถอดรหัส aes128gcm */
async function fakeDevice() {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const uaPub = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hk = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bs(salt), info: bs(info) }, await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]), n * 8));
  const cat = (...p: Uint8Array[]) => {
    const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0));
    let i = 0;
    for (const x of p) {
      o.set(x, i);
      i += x.length;
    }
    return o;
  };
  const te = (s: string) => new TextEncoder().encode(s);
  return {
    p256dh: b64u.enc(uaPub),
    auth: b64u.enc(auth),
    async decrypt(body: Uint8Array): Promise<string> {
      const salt = body.slice(0, 16);
      const idlen = body[20];
      const asPub = body.slice(21, 21 + idlen);
      const ct = body.slice(21 + idlen);
      const asKey = await crypto.subtle.importKey("raw", bs(asPub), { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.privateKey, 256));
      const ikm = await hk(auth, shared, cat(te("WebPush: info\0"), uaPub, asPub), 32);
      const cek = await hk(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await hk(salt, ikm, te("Content-Encoding: nonce\0"), 12);
      const key = await crypto.subtle.importKey("raw", bs(cek), "AES-GCM", false, ["decrypt"]);
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(nonce) }, key, bs(ct)));
      expect(pt[pt.length - 1]).toBe(2); // ตัวคั่น record สุดท้าย
      return new TextDecoder().decode(pt.slice(0, -1));
    },
  };
}

describe("Web Push crypto", () => {
  it("aes128gcm (RFC 8291): อุปกรณ์ถอดรหัสได้", async () => {
    const d = await fakeDevice();
    const body = await encryptPayload(new TextEncoder().encode('{"title":"hi"}'), d.p256dh, d.auth);
    expect(await d.decrypt(body)).toBe('{"title":"hi"}');
  });

  it("VAPID: JWT ES256 ตรวจลายเซ็นผ่าน · aud = origin ของ endpoint · k = public key", async () => {
    const k = await vapidKeys();
    const h = await vapidAuth("https://fcm.googleapis.com/fcm/send/abc", k);
    const [, t, kk] = h.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(kk).toBe(k.publicKey);
    const [hd, cl, sig] = t.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64u.dec(cl)))).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:test@example.com" });
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k.verifyKey, bs(b64u.dec(sig)), bs(new TextEncoder().encode(`${hd}.${cl}`)))).toBe(true);
  });

  it("ส่งได้เฉพาะ push service ที่รู้จัก (กัน SSRF)", () => {
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(allowedEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(allowedEndpoint("https://evil.example/x")).toBe(false);
    expect(allowedEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(allowedEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
  });
});

describe("service worker", () => {
  it("มีตัวจัดการ push + notificationclick · เปิดเฉพาะ URL ในแอป · ไม่แสดงรูปจากข้อความ", () => {
    const sw = Object.values(import.meta.glob("../public/sw.js", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0];
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('addEventListener("notificationclick"');
    expect(sw).toContain('d.url.startsWith("/")');
    expect(sw).not.toMatch(/image:\s/);
    // #notify-look: รูปคนส่งเป็น icon ได้เฉพาะของเรา/รูป Google
    expect(sw).toContain('d.icon.startsWith(B + "/") || d.icon.startsWith("https://lh3.googleusercontent.com/")');
  });
});

describe("การแจ้งเตือน", () => {
  it("ลงทะเบียนอุปกรณ์: ตรวจ endpoint/keys · ไม่มีคีย์ VAPID = enabled false", async () => {
    const ctx = ctxOf(await mkUser());
    const d = await fakeDevice();
    await expect(Push.subscribe(ctx, { endpoint: "https://evil.example/x", keys: d })).rejects.toEqual(code("invalid_endpoint"));
    const st = await Push.subscribe(ctx, { endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`, keys: d });
    expect(st).toMatchObject({ enabled: false, devices: 1 });
  });

  it("ผู้รับ: DM = คู่สนทนา · บล็อก = ไม่แจ้ง · ห้องเซิร์ฟเวอร์ = เฉพาะ @แท็กสมาชิก · วัยรุ่นถูกคนแปลกหน้าแท็ก = ไม่แจ้ง", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await befriend(a, b);
    const dm = await startDm(ctxOf(a), b);
    expect(await Push.messageRecipients(env.DB, `dm:${dm}`, a, "hi")).toEqual([b]);
    await env.DB.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").bind(b, a).run();
    expect(await Push.messageRecipients(env.DB, `dm:${dm}`, a, "hi")).toEqual([]);

    const owner = await mkUser();
    const adult = await mkUser();
    const teen = await mkUser({ birth: birthForAge(15), zone: "sg" });
    const outsider = await mkUser();
    const srv = await createServer(ctxOf(owner), { name: `S${Date.now()}`, country_zone: "sg" });
    for (const u of [adult, teen]) await env.DB.prepare("INSERT INTO members (server_id, user_id, joined_at) VALUES (?, ?, 0)").bind(srv, u).run();
    const ch = (await listChannels(ctxOf(owner), srv))[0];
    const name = async (u: string) => (await env.DB.prepare("SELECT username FROM profiles WHERE id = ?").bind(u).first<{ username: string }>())!.username;
    const room = `channel:${ch.id}`;
    expect(await Push.messageRecipients(env.DB, room, owner, "no mention")).toEqual([]);
    const got = await Push.messageRecipients(env.DB, room, owner, `@${await name(adult)} @${await name(teen)} @${await name(outsider)} go`);
    expect(got).toEqual([adult]);
  });

  it("ส่ง: ปิดเสียงแชท = ข้าม · ซ่อนข้อความบนจอล็อก · 410 = ลบ subscription · ไม่มีคีย์ = ไม่ส่ง", async () => {
    const keys = await vapidKeys();
    const E = { ...env, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject };
    const u1 = await mkUser();
    const u2 = await mkUser();
    const u3 = await mkUser();
    const devs = await Promise.all([fakeDevice(), fakeDevice(), fakeDevice()]);
    const eps = [u1, u2, u3].map(() => `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`);
    for (const [i, u] of [u1, u2, u3].entries()) await Push.subscribe({ ...ctxOf(u), env: E }, { endpoint: eps[i], keys: devs[i] });
    await befriend(u1, u2);
    const dm = await startDm(ctxOf(u1), u2);
    await Push.setMute(ctxOf(u2), `dm:${dm}`, null);
    await Push.setHideContent(ctxOf(u3), true);
    const sent: { url: string; body: Uint8Array; headers: Headers }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: new Uint8Array(init.body as ArrayBuffer), headers: new Headers(init.headers) });
      return new Response(null, { status: url === eps[2] ? 410 : 201 });
    }) as unknown as typeof fetch;
    const n = await Push.deliver(E, { users: [u1, u2, u3], room: `dm:${dm}`, title: "Nok", body: "secret text", url: "/c/x", urgent: true }, 40, f);
    expect(n).toBe(2); // u2 ปิดเสียง
    expect(sent.map((s) => s.url).sort()).toEqual([eps[0], eps[2]].sort());
    const s1 = sent.find((s) => s.url === eps[0])!;
    expect(s1.headers.get("content-encoding")).toBe("aes128gcm");
    expect(s1.headers.get("urgency")).toBe("high");
    expect(s1.headers.get("authorization")).toMatch(/^vapid t=/);
    expect(JSON.parse(await devs[0].decrypt(s1.body))).toMatchObject({ title: "Nok", body: "secret text", url: "/chat/c/x" });
    expect(JSON.parse(await devs[2].decrypt(sent.find((s) => s.url === eps[2])!.body))).toMatchObject({ title: "AaiixZ Chat", body: "", hidden: true });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM push_subscriptions WHERE endpoint = ?").bind(eps[2]).first("n")).toBe(0);
    expect(await Push.deliver(env, { users: [u1], title: "x", body: "y", url: "/" }, 40, f)).toBe(0); // ไม่มีคีย์ VAPID
  });

  it("งบต่อรอบ: ส่งไม่เกิน budget (เพดาน subrequest Workers Free)", async () => {
    const keys = await vapidKeys();
    const E = { ...env, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject };
    const u = await mkUser();
    const d = await fakeDevice();
    for (let i = 0; i < 5; i++) await Push.subscribe(ctxOf(u), { endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`, keys: d });
    let calls = 0;
    const f = (async () => (calls++, new Response(null, { status: 201 }))) as unknown as typeof fetch;
    expect(await Push.deliver(E, { users: [u], title: "t", body: "b", url: "/" }, 3, f)).toBe(3);
    expect(calls).toBe(3);
    expect(Push.PUSH_BUDGET).toBeLessThanOrEqual(45);
  });
});
