/** #notify-contract-v2 (arena-superapp docs/notify-contract.md v2): คีย์สาธารณะ · ลิงก์เต็มของแอป · kind/badge · push ทดสอบ */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { b64u } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { startDm } from "../src/server/services/dm";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const SHELL = "https://app.aaiixz.com";
const code = (c: string) => expect.objectContaining({ code: c });

async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}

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

describe("#notify-contract-v2", () => {
  it("ข้อ 2: GET /api/push/key ไม่ต้องล็อกอิน · ไม่มีคีย์ VAPID = 404", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/push/key`);
    expect(r.status).toBe(404); // test env ไม่มีคีย์
    const ok = await SELF.fetch(`${ORIGIN}/api/push/key`, { headers: { Origin: SHELL } });
    expect(ok.status).toBe(404);
    expect(Push.pushKeys(E)?.publicKey).toBe(E.VAPID_PUBLIC_KEY);
  });

  it("ข้อ 2: router คืน publicKey + Cache-Control public, max-age=3600", async () => {
    const { handleApi } = await import("../src/server/router");
    const r = (await handleApi(new Request(`${ORIGIN}/api/push/key`), E))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(await r.json()).toEqual({ publicKey: E.VAPID_PUBLIC_KEY });
  });

  it("ข้อ 3+5: สมัครจาก app.aaiixz.com = upsert ตาม endpoint · ลิงก์ https://app.aaiixz.com/chat/... · kind message + badge · ทุกเครื่อง", async () => {
    const a = await mkUser({ name: "Ann" });
    const b = await mkUser({ name: "Bee" });
    await befriend(a, b);
    const dm = `dm:${await startDm(ctxOf(a), b)}`;
    const phone = await device();
    const pc = await device();
    expect(Push.pushOrigin(E, SHELL, SHELL)).toBe(SHELL); // ได้จาก origin เดียวกัน (route /chat) ก็จำ origin ของแอป
    await Push.subscribe(ctxOf(b), phone, SHELL);
    await Push.subscribe(ctxOf(b), phone, SHELL); // ส่งซ้ำทุก 12 ชม. = แถวเดิม
    await Push.subscribe(ctxOf(b), pc, null);
    expect(await Push.pushStatus(ctxOf(b))).toMatchObject({ devices: 2, app_devices: 1 }); // ข้อ 7: arena รู้ว่ามีเครื่องในแอป
    const ps = pushService();
    expect(await Push.deliver(E, { users: [b], room: dm, title: "Ann", body: "hi", url: `/c/${encodeURIComponent(dm)}`, urgent: true, ttl: 86400 }, 40, ps.f)).toBe(2);
    const byUrl = new Map(ps.sent.map((s) => [s.url, s]));
    const p1 = await phone.decrypt(byUrl.get(phone.endpoint)!.body);
    const p2 = await pc.decrypt(byUrl.get(pc.endpoint)!.body);
    expect(p1).toMatchObject({ title: "Ann", body: "hi", tag: dm, kind: "message", badge: 1, hidden: false });
    expect(p1.url).toBe(`${SHELL}/chat/c/${encodeURIComponent(dm)}`);
    expect(p2.url).toBe(`/chat/c/${encodeURIComponent(dm)}`);
    expect(p2.badge).toBe(1);
    // ข้อ 4: Urgency high · TTL 86400 · Topic ต่อห้อง
    const h = byUrl.get(phone.endpoint)!.headers;
    expect(h.get("Urgency")).toBe("high");
    expect(h.get("TTL")).toBe("86400");
    expect(h.get("Topic")).toBeTruthy();
  });

  it("ข้อ 5: badge = ห้องที่ยังไม่อ่าน (ไม่นับห้องปิดเสียง · ห้องของข้อความนี้นับ 1)", async () => {
    const me = await mkUser({ name: "Me" });
    const x = await mkUser({ name: "X" });
    const y = await mkUser({ name: "Y" });
    const z = await mkUser({ name: "Z" });
    const now = Date.now();
    const rooms: string[] = [];
    for (const o of [x, y, z]) {
      await befriend(o, me);
      const id = await startDm(ctxOf(o), me);
      await env.DB.prepare("UPDATE dm_threads SET last_message_at = ?, last_author = ? WHERE id = ?").bind(now - 1000, o, id).run();
      rooms.push(`dm:${id}`);
    }
    await env.DB.prepare("INSERT INTO chat_mutes (user_id, room, until, created_at) VALUES (?, ?, NULL, 0)").bind(me, rooms[2]).run();
    // ข้อความใหม่ในห้องแรก: ห้องแรก (1) + ห้องสอง (ยังไม่อ่าน) · ห้องสาม ปิดเสียง = ไม่นับ
    expect((await Push.unreadBadges(env.DB, [me], rooms[0], now)).get(me)).toBe(2);
    await env.DB.prepare("INSERT INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)").bind(me, rooms[1], now).run();
    expect((await Push.unreadBadges(env.DB, [me], rooms[0], now)).get(me)).toBe(1);
  });

  it("#icon-badge-count-chat: payload มี room + mid · tag ต่อห้อง · badge = ยอดข้อความค้างจริงของห้องนี้ (จาก DO) + ห้องอื่นห้องละ 1", async () => {
    const me = await mkUser({ name: "Me" });
    const x = await mkUser({ name: "X" });
    const y = await mkUser({ name: "Y" });
    const now = Date.now();
    const rooms: string[] = [];
    for (const o of [x, y]) {
      await befriend(o, me);
      const id = await startDm(ctxOf(o), me);
      await env.DB.prepare("UPDATE dm_threads SET last_message_at = ?, last_author = ? WHERE id = ?").bind(now - 1000, o, id).run();
      rooms.push(`dm:${id}`);
    }
    await env.DB.prepare("INSERT INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)").bind(me, rooms[0], now - 5000).run();
    const seen: [string, number][] = [];
    const roomUnread = (uid: string, since: number) => (seen.push([uid, since]), 4);
    // ห้องนี้ 4 ข้อความ + ห้อง y 1 = 5 · DO ได้เวลาอ่านล่าสุดของผู้รับ
    expect((await Push.unreadBadges(env.DB, [me], rooms[0], now, roomUnread)).get(me)).toBe(5);
    expect(seen).toEqual([[me, now - 5000]]);
    // DO นับได้ 0 (D1 หน่วง) = ยังนับ 1 · ไม่เคยอ่าน = since 0
    expect((await Push.unreadBadges(env.DB, [me], rooms[1], now, (_u, since) => (seen.push([me, since]), 0))).get(me)).toBe(2);
    expect(seen[1]).toEqual([me, 0]);
    const d = await device();
    await Push.subscribe(ctxOf(me), d, SHELL);
    const ps = pushService();
    await Push.deliver(E, { users: [me], room: rooms[0], title: "X", body: "hi", url: "/c/x", mid: "m_123", roomUnread, urgent: true, ttl: 86400 }, 40, ps.f);
    const p = await d.decrypt(ps.sent[0].body);
    expect(p).toMatchObject({ tag: rooms[0], room: rooms[0], mid: "m_123", badge: 5, kind: "message" });
  });

  it("#sticker-auto-lang: สติกเกอร์ตัวเดียว แจ้งเตือนเป็นคำตามภาษาผู้รับ · ไม่มีภาษา = ไทย · ตัวเดิม/ข้อความปกติ = เหมือนเดิม", async () => {
    const users = [await mkUser(), await mkUser(), await mkUser()];
    const devs = await Promise.all(users.map(() => device()));
    for (const [i, l] of ["th", "lo", null].entries()) {
      await env.DB.prepare("UPDATE profiles SET ui_locale = ? WHERE id = ?").bind(l, users[i]).run();
      await Push.subscribe(ctxOf(users[i]), devs[i], null);
    }
    const bodies = async (content: string) => {
      const ps = pushService();
      await Push.deliver(E, { users, room: "dm:x", title: "t", ...Push.messagePush(content), url: "/c/x", urgent: true, ttl: 60 }, 40, ps.f);
      return Promise.all(devs.map(async (d) => (await d.decrypt(ps.sent.find((x) => x.url === d.endpoint)!.body)).body));
    };
    expect((await bodies(Push.stickerPush("stk-3d-everyday-hello"))).slice(0, 2)).toEqual(["สติกเกอร์ · หวัดดี", "ສະຕິກເກີ · ສະບາຍດີ"]);
    expect(await bodies(Push.stickerPush("stk-hype-gg"))).toEqual(["สติกเกอร์", "ສະຕິກເກີ", "สติกเกอร์"]);
    expect(Push.messagePush("stk:stk-3d-everyday-hello")).toMatchObject({ ptype: "text", body: "stk:stk-3d-everyday-hello" });
    expect(Push.messagePush(null)).toMatchObject({ ptype: "text", body: "" });
  });

  it("สาย: kind call ไม่มี badge", async () => {
    const u = await mkUser();
    const d = await device();
    await Push.subscribe(ctxOf(u), d, SHELL);
    const ps = pushService();
    await Push.deliver(E, { users: [u], room: "dm:x", title: "t", body: "b", url: "/c/x", kind: "call", call: { room: "dm:x", id: "c1" }, urgent: true, ttl: 30 }, 40, ps.f);
    const p = await d.decrypt(ps.sent[0].body);
    expect(p.kind).toBe("call");
    expect(p.badge).toBeUndefined();
    expect(p.room).toBeUndefined(); // room/mid เฉพาะข้อความ (สายใช้ call.room)
    expect(p.mid).toBeUndefined();
  });

  it("ข้อ 6: push ทดสอบ เฉพาะ endpoint ของบัญชีตัวเอง · เว้น 12 วิ · 410 = ลบ", async () => {
    const u = await mkUser({ name: "Tester" });
    const other = await mkUser();
    const d = await device();
    await Push.subscribe(ctxOf(u), d, SHELL);
    const ps = pushService();
    await expect(Push.sendTestPush({ ...ctxOf(other), env: E }, d.endpoint, ps.f)).rejects.toEqual(code("not_found"));
    await expect(Push.sendTestPush({ ...ctxOf(null), env: E }, d.endpoint, ps.f)).rejects.toBeTruthy();
    const ctx = { ...ctxOf(u), env: E };
    expect(await Push.sendTestPush(ctx, d.endpoint, ps.f)).toEqual({ sent: true });
    const p = await d.decrypt(ps.sent[0].body);
    expect(p).toMatchObject({ title: "AaiixZ Chat", tag: "push-test", kind: "test", url: `${SHELL}/chat/home` });
    expect(String(p.body)).toContain("ทดสอบ");
    await expect(Push.sendTestPush(ctx, d.endpoint, ps.f)).rejects.toEqual(code("rate_limited"));
    await env.DB.prepare("UPDATE push_subscriptions SET last_test_at = 0 WHERE endpoint = ?").bind(d.endpoint).run();
    ps.gone.add(d.endpoint);
    expect(await Push.sendTestPush(ctx, d.endpoint, ps.f)).toEqual({ sent: false, gone: true });
    expect((await Push.pushStatus(ctxOf(u))).devices).toBe(0);
  });

  it("ข้อ 6: POST /api/push/test ต้องล็อกอิน + CSRF", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    const r0 = await SELF.fetch(`${ORIGIN}/api/push/test`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{}" });
    expect(r0.status).toBe(401);
    const r1 = await SELF.fetch(`${ORIGIN}/api/push/test`, { method: "POST", headers: { Origin: ORIGIN, Cookie: `__Host-eh_sid=${s.token}`, "Content-Type": "application/json" }, body: "{}" });
    expect(r1.status).toBe(403);
    const r2 = await SELF.fetch(`${ORIGIN}/api/push/test`, { method: "POST", headers: { Origin: ORIGIN, Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/none" }) });
    expect(r2.status).toBe(422); // test env ไม่มีคีย์ VAPID = push_disabled
  });
});
