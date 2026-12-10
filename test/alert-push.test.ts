/** #error-alert-chat-push: POST /api/push/alert (Bearer ALERT_PUSH_KEY) → ทุกเครื่องของแอดมินแชท · Urgency high · 404/410 ลบ subscription */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import type { Env } from "../src/server/env";
import { b64u } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { mkUser } from "./helpers";

const KEY = "alert-test-key-not-a-real-secret-0123456789";
let E: Env;
beforeAll(async () => {
  const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", k.privateKey)) as JsonWebKey;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", k.publicKey)) as ArrayBuffer);
  E = { ...env, VAPID_PUBLIC_KEY: b64u.enc(pub), VAPID_PRIVATE_KEY: jwk.d!, VAPID_SUBJECT: "mailto:test@example.com", SITE_URL: "https://arena.aaiixz.com" } as Env;
});

/** อุปกรณ์จำลอง + ถอด payload */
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
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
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

/** push service จำลอง: เก็บคำขอ · endpoint ใน gone ตอบ 410 */
function pushService(gone = new Set<string>()) {
  const sent: { url: string; body: Uint8Array; headers: Headers }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    sent.push({ url, body: new Uint8Array(init!.body as ArrayBuffer), headers: new Headers(init!.headers) });
    return new Response(null, { status: gone.has(url) ? 410 : 201 });
  }) as typeof fetch;
  return { f, sent, gone };
}

async function sub(uid: string, d: Awaited<ReturnType<typeof device>>) {
  await env.DB.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, 0)").bind(crypto.randomUUID(), uid, d.endpoint, d.keys.p256dh, d.keys.auth).run();
}
const alert = { kind: "alert", title: "Arena Super Apps: error พุ่ง", body: "voice · file_type_not_allowed · 12×", url: "/admin", tag: "sa-alert-voice" };

describe("#error-alert-chat-push", () => {
  it("key: ต้อง Bearer ตรง (≥ 32 ตัว) · ไม่ตั้ง key = ปิด", async () => {
    const K = { ...E, ALERT_PUSH_KEY: KEY } as Env;
    expect(await Push.alertKeyOk(K, `Bearer ${KEY}`)).toBe(true);
    expect(await Push.alertKeyOk(K, `Bearer ${KEY}x`)).toBe(false);
    expect(await Push.alertKeyOk(K, KEY)).toBe(false);
    expect(await Push.alertKeyOk(K, null)).toBe(false);
    expect(await Push.alertKeyOk(E, `Bearer ${KEY}`)).toBe(false);
    expect(await Push.alertKeyOk({ ...E, ALERT_PUSH_KEY: "short" } as Env, "Bearer short")).toBe(false);
  });

  it("route: ไม่มี/ผิด key = 401 (ไม่ต้องมี cookie/Origin) · ไม่ใช่ CSRF 403", async () => {
    const r1 = await SELF.fetch("https://example.com/api/push/alert", { method: "POST", body: JSON.stringify(alert) });
    expect(r1.status).toBe(401);
    const r2 = await SELF.fetch("https://example.com/api/push/alert", { method: "POST", headers: { Authorization: "Bearer wrong" }, body: JSON.stringify(alert) });
    expect(r2.status).toBe(401);
  });

  it("body: kind ต้องเป็น alert · ต้องมี title · url ต้องเป็น path ในแอป · tag ตัวอักษรปลอดภัย", () => {
    expect(Push.parseAlert(alert)).toEqual({ title: alert.title, body: alert.body, url: "/admin", tag: "sa-alert-voice" });
    expect(() => Push.parseAlert({ ...alert, kind: "message" })).toThrow();
    expect(() => Push.parseAlert({ ...alert, title: " " })).toThrow();
    expect(() => Push.parseAlert({ ...alert, url: "https://evil.example/x" })).toThrow();
    expect(() => Push.parseAlert({ ...alert, url: "//evil.example" })).toThrow();
    expect(() => Push.parseAlert({ ...alert, tag: "a b<c>" })).toThrow();
    expect(Push.parseAlert({ kind: "alert", title: "x" })).toMatchObject({ url: "/admin", tag: "alert" });
  });

  it("ส่งทุกเครื่องของแอดมิน (ผู้ใช้ทั่วไปไม่ได้) · Urgency high · payload kind alert · 410 = ลบ subscription", async () => {
    await env.DB.prepare("DELETE FROM app_admins").run();
    const admin = await mkUser({ admin: true });
    const user = await mkUser();
    const [d1, d2, d3] = [await device(), await device(), await device()];
    await sub(admin, d1);
    await sub(admin, d2);
    await sub(user, d3);
    const ps = pushService(new Set([d2.endpoint]));
    const r = await Push.sendAlert(E, Push.parseAlert(alert), ps.f);
    expect(r).toEqual({ devices: 2, sent: 1, removed: 1 });
    expect(ps.sent.map((s) => s.url).sort()).toEqual([d1.endpoint, d2.endpoint].sort());
    expect(ps.sent.every((s) => s.headers.get("Urgency") === "high")).toBe(true);
    const p = await d1.decrypt(ps.sent.find((s) => s.url === d1.endpoint)!.body);
    expect(p).toMatchObject({ kind: "alert", title: alert.title, body: alert.body, tag: "sa-alert-voice" });
    expect(String(p.url)).toMatch(/\/admin$/);
    expect(await env.DB.prepare("SELECT 1 FROM push_subscriptions WHERE endpoint = ?").bind(d2.endpoint).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 AS x FROM push_subscriptions WHERE endpoint = ?").bind(d1.endpoint).first()).toEqual({ x: 1 });
  });
});
