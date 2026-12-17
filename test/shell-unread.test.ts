/** #arena-unread-api: GET /api/shell/unread — ตัวเลขยังไม่อ่านให้ shell app.aaiixz.com · CORS เฉพาะ SHELL_ORIGINS · ไม่มีเนื้อหาข้อความ */
import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import * as S from "../src/server/services/servers";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const SHELL = "https://app.aaiixz.com";
const URL_ = `${ORIGIN}/api/shell/unread`;
let owner: string, member: string, room: string;

const cookie = async (uid: string) => {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, csrf: s.csrf };
};

beforeAll(async () => {
  owner = await mkUser({ name: "Owner" });
  member = await mkUser({ name: "Member" });
  const server = await S.createServer(ctxOf(owner), { name: "Unread Srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(member), server);
  room = `channel:${(await S.listChannels(ctxOf(owner), server))[0].id}`;
  const o = await cookie(owner);
  for (const c of ["secret one", "secret two", "secret three"]) {
    const r = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, {
      method: "POST",
      headers: { Cookie: o.Cookie, "x-csrf-token": o.csrf, Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ content: c, nonce: crypto.randomUUID() }),
    });
    expect(r.status).toBe(201);
  }
  await runDurableObjectAlarm(env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room))); // last_message_at → D1
});

describe("GET /api/shell/unread", () => {
  it("ล็อกอิน + Origin shell → 200 + ACAO เฉพาะ shell + credentials · รวม/ต่อห้อง · ไม่มีเนื้อหา", async () => {
    const r = await SELF.fetch(URL_, { headers: { Cookie: (await cookie(member)).Cookie, Origin: SHELL } });
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
    expect(r.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(r.headers.get("Vary")).toContain("Origin");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const b = (await r.json()) as { unread: number; rooms: number; exact: boolean; top: Record<string, unknown>[] };
    expect(b).toMatchObject({ unread: 3, rooms: 1, exact: true });
    expect(b.top).toEqual([{ room, kind: "channel", title: "Unread Srv", unread: 3, last_at: expect.any(Number) }]);
    expect(JSON.stringify(b)).not.toContain("secret");
  });

  it("ข้อความของตัวเองไม่นับ", async () => {
    const r = await SELF.fetch(URL_, { headers: { Cookie: (await cookie(owner)).Cookie, Origin: SHELL } });
    expect(await r.json()).toEqual({ unread: 0, rooms: 0, exact: true, top: [] });
  });

  it("ห้องที่ปิดเสียงไม่นับ (ตรงกับ badge แท็บแชท)", async () => {
    await env.DB.prepare("INSERT INTO chat_mutes (user_id, room, until, created_at) VALUES (?, ?, NULL, ?)").bind(member, room, Date.now()).run();
    const r = await SELF.fetch(URL_, { headers: { Cookie: (await cookie(member)).Cookie, Origin: SHELL } });
    expect(await r.json()).toEqual({ unread: 0, rooms: 0, exact: true, top: [] });
    await env.DB.prepare("DELETE FROM chat_mutes WHERE user_id = ? AND room = ?").bind(member, room).run();
  });

  it("ไม่ล็อกอิน → 401 (shell อ่านได้เพื่อพาไปล็อกอิน)", async () => {
    const r = await SELF.fetch(URL_, { headers: { Origin: SHELL } });
    expect(r.status).toBe(401);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
  });

  it("Origin อื่น (รวม aaiixz.com / http://app) ไม่มี ACAO · endpoint อื่นไม่เปิดให้ shell", async () => {
    const c = (await cookie(member)).Cookie;
    for (const o of ["https://aaiixz.com", "http://app.aaiixz.com", "https://evil.app.aaiixz.com", "https://rrevx.com"]) {
      const r = await SELF.fetch(URL_, { headers: { Cookie: c, Origin: o } });
      expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    const other = await SELF.fetch(`${ORIGIN}/api/chats`, { headers: { Cookie: c, Origin: SHELL } });
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("preflight: shell + GET → 204 (GET เท่านั้น) · shell + POST/endpoint อื่น → 403", async () => {
    const ok = await SELF.fetch(URL_, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "GET" } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
    expect(ok.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST, DELETE");
    expect(ok.headers.get("Access-Control-Allow-Headers")).toBe("content-type, accept");
    const sub = await SELF.fetch(`${ORIGIN}/api/push/subscriptions`, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "POST" } });
    expect(sub.status).toBe(204);
    expect((await SELF.fetch(`${ORIGIN}/api/push/prefs`, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "PUT" } })).status).toBe(403);
    expect((await SELF.fetch(URL_, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "POST" } })).status).toBe(403);
    expect((await SELF.fetch(`${ORIGIN}/api/chats`, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "GET" } })).status).toBe(403);
  });

  it("SHELL_ORIGINS ตั้งเอง = ใช้รายการนั้น", async () => {
    const { withSecurity } = await import("../src/server/security");
    const req = new Request(URL_, { headers: { Origin: "https://preview.example" } });
    const res = withSecurity(new Response("{}"), { ...env, SHELL_ORIGINS: "https://preview.example" }, req, "api");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://preview.example");
    expect(withSecurity(new Response("{}"), env, req, "api").headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("push จาก shell (/api/push · /api/push/subscriptions)", () => {
  const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/shell-test", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
  const shellEnv = { ...env, PUSH_EXTRA_ORIGINS: SHELL };

  it("GET /api/push จาก shell → ACAO", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/push`, { headers: { Cookie: (await cookie(member)).Cookie, Origin: SHELL } });
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
  });

  it("CSRF: shell + json + same-site ผ่านโดยไม่มี x-csrf-token · ขาดข้อใดข้อหนึ่ง = ไม่ผ่าน", async () => {
    const { checkCsrf } = await import("../src/server/http");
    const st = { ctx: ctxOf(member), session: { userId: member, csrf: "x" }, token: "t" } as never;
    const req = (h: Record<string, string>, path = "/api/push/subscriptions", method = "POST") => new Request(`${ORIGIN}${path}`, { method, headers: h });
    const ok = { Origin: SHELL, "Content-Type": "application/json", "Sec-Fetch-Site": "same-site" };
    expect(checkCsrf(shellEnv, req(ok), st)).toBeNull();
    expect(checkCsrf(shellEnv, req({ Origin: SHELL, "Content-Type": "application/json" }), st)).toBeNull();
    expect(checkCsrf(shellEnv, req(ok, "/api/push/subscriptions", "DELETE"), st)).toBeNull();
    // #apk-call-no-ring: แอป APK เรียกจากหน้า app.aaiixz.com/chat (route เดียวกัน) = same-origin ต้องผ่านโดยไม่มี x-csrf-token (ลงทะเบียน token FCM)
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "same-origin" }), st)).toBeNull();
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "same-origin" }, "/api/push/fcm"), st)).toBeNull();
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "same-origin" }, "/api/push/fcm", "DELETE"), st)).toBeNull();
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "same-origin", "Content-Type": "text/plain" }, "/api/push/fcm"), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "same-origin" }, "/api/servers"), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req({ ...ok, "Content-Type": "text/plain" }), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req({ ...ok, "Sec-Fetch-Site": "cross-site" }), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req({ ...ok, Origin: "https://evil.example" }), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req(ok, "/api/push/prefs", "PUT"), st)?.message).toBe("csrf_origin");
    expect(checkCsrf(shellEnv, req(ok, "/api/servers"), st)?.message).toBe("csrf_origin");
  });

  it("POST /api/push/subscriptions จาก shell → เก็บ origin = app.aaiixz.com · DELETE ได้", async () => {
    const { handleApi } = await import("../src/server/router");
    const h = { Cookie: (await cookie(member)).Cookie, Origin: SHELL, "Content-Type": "application/json", "Sec-Fetch-Site": "same-site" };
    const r = (await handleApi(new Request(`${ORIGIN}/api/push/subscriptions`, { method: "POST", headers: h, body: JSON.stringify(SUB) }), shellEnv))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
    const row = await env.DB.prepare("SELECT origin FROM push_subscriptions WHERE endpoint = ?").bind(SUB.endpoint).first<{ origin: string }>();
    expect(row?.origin).toBe(SHELL);
    const d = (await handleApi(new Request(`${ORIGIN}/api/push/subscriptions`, { method: "DELETE", headers: h, body: JSON.stringify({ endpoint: SUB.endpoint }) }), shellEnv))!;
    expect(d.status).toBe(200);
  });
});

describe("#apk-call-no-ring: token FCM จากแอป (same-origin บน app.aaiixz.com) ลงทะเบียนได้", () => {
  it("POST /api/push/fcm same-origin + JSON ไม่มี csrf = 200 และมีแถวใน fcm_tokens · ไม่ใช่ JSON = 403", async () => {
    const { handleApi } = await import("../src/server/router");
    const shellEnv = { ...env, PUSH_EXTRA_ORIGINS: SHELL };
    const h = { Cookie: (await cookie(member)).Cookie, Origin: SHELL, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" };
    const token = "apk-call-no-ring-" + "t".repeat(30);
    const r = (await handleApi(new Request(`${ORIGIN}/api/push/fcm`, { method: "POST", headers: h, body: JSON.stringify({ token, app: "com.aaiixz.arena", ver: "1.4.0" }) }), shellEnv))!;
    expect(r.status).toBe(200);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM fcm_tokens WHERE user_id = ? AND token = ?").bind(member, token).first<{ n: number }>()).toEqual({ n: 1 });
    const bad = (await handleApi(new Request(`${ORIGIN}/api/push/fcm`, { method: "POST", headers: { ...h, "Content-Type": "text/plain" }, body: "x" }), shellEnv))!;
    expect(bad.status).toBe(403);
  });
});
