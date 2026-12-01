/**
 * Web Push (#esport-discordlike PR-A) — ทำเองด้วย WebCrypto ไม่ใช้ library/บริการเสียเงิน
 * - เข้ารหัส payload แบบ aes128gcm (RFC 8291 + RFC 8188)
 * - VAPID (RFC 8292): JWT ES256 ลงชื่อด้วย VAPID_PRIVATE_KEY (Worker secret · Kelvin ตั้งเอง ห้ามลง repo)
 * - ส่งได้เฉพาะ push service ที่รู้จัก (กัน SSRF ผ่าน endpoint ที่ผู้ใช้ส่งมา)
 */

export const b64u = {
  enc(buf: ArrayBuffer | Uint8Array): string {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec(s: string): Uint8Array {
    const p = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(p + "===".slice((p.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

/** push service ที่อนุญาต (Chrome/Edge/Android = FCM · Firefox · Safari/iOS · Windows) */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

export function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname)) && endpoint.length <= 1024;
  } catch {
    return false;
  }
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const utf8 = (s: string) => new TextEncoder().encode(s);
/** TS 5.7+ แยก Uint8Array<ArrayBufferLike> กับ BufferSource */
const bs = (u: Uint8Array) => u as unknown as BufferSource;

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", bs(ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bs(salt), info: bs(info) }, key, bytes * 8));
}

/** RFC 8291: เข้ารหัสข้อความสำหรับ subscription (p256dh + auth ของเบราว์เซอร์) */
export async function encryptPayload(payload: Uint8Array, p256dh: string, auth: string, opts: { salt?: Uint8Array; asKeys?: CryptoKeyPair } = {}) {
  const uaPublic = b64u.dec(p256dh);
  const authSecret = b64u.dec(auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("bad_subscription_keys");
  const as = opts.asKeys ?? ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", as.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", bs(uaPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(utf8("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", bs(cek), "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: bs(nonce) }, key, bs(concat(payload, new Uint8Array([2])))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

/** VAPID: Authorization header (JWT ES256 อายุ 12 ชม.) */
export async function vapidAuth(endpoint: string, keys: { publicKey: string; privateKey: string; subject: string }, now = Date.now()): Promise<string> {
  const pub = b64u.dec(keys.publicKey);
  if (pub.length !== 65) throw new Error("bad_vapid_public_key");
  const jwk: JsonWebKey = { kty: "EC", crv: "P-256", x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), d: keys.privateKey, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64u.enc(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u.enc(utf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, bs(utf8(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64u.enc(sig)}, k=${keys.publicKey}`;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** ส่ง 1 ข้อความ · คืนสถานะ HTTP (404/410 = subscription หมดอายุ → ลบ) */
export async function sendPush(
  f: typeof fetch,
  target: PushTarget,
  payload: unknown,
  keys: { publicKey: string; privateKey: string; subject: string },
  opts: { ttl?: number; urgency?: "high" | "normal"; topic?: string } = {},
): Promise<number> {
  if (!allowedEndpoint(target.endpoint)) return 410;
  const body = await encryptPayload(utf8(JSON.stringify(payload)), target.p256dh, target.auth);
  const headers: Record<string, string> = {
    Authorization: await vapidAuth(target.endpoint, keys),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(opts.ttl ?? 86400),
    Urgency: opts.urgency ?? "normal",
  };
  // topic = แทนที่การแจ้งเตือนเก่าที่ยังไม่ส่งถึงเครื่อง (ห้องเดียวกัน) · ≤32 ตัว base64url
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const res = await f(target.endpoint, { method: "POST", headers, body: bs(body) });
  return res.status;
}
