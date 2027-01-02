/**
 * #chat-domain 1ข (issue 283): chat.aaiixz.com = ที่อยู่ที่สองของแชทตัวเดียวกัน · arena ใช้ต่อ · ข้ามโดเมนเขียนไม่ได้ทั้งสองทาง รวม WebSocket
 */
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { assetLinks } from "@/lib/assetlinks";
import { inviteToken } from "@/lib/qr-invite";
import { isExtraWebOrigin, webOrigins } from "@/lib/web-origins";
import { createSession } from "../src/server/auth/session";
import { signSsoCode } from "../src/server/auth/sso";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { allowedOrigin, pageCsp } from "../src/server/security";
import * as Push from "../src/server/services/push";
import { CALLBACK, domainVerdict, HOST, shellReady, WORKER } from "../scripts/chat-domain-lib.mjs";
import wrangler from "../wrangler.jsonc?raw";
import deployWf from "../.github/workflows/deploy-production.yml?raw";
import moveWf from "../.github/workflows/move-d1.yml?raw";
import { ctxOf, mkUser } from "./helpers";

const ARENA = "https://arena.aaiixz.com";
const CHAT = "https://chat.aaiixz.com";
const APP = "https://app.aaiixz.com";
const KEY = "test-vector-key-not-a-secret-0123456789abcdef";
const E = { ...env, SITE_URL: ARENA, WEB_ORIGINS: CHAT, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "x" } as unknown as Env;
const call = async (url: string, init: RequestInit = {}, e: Env = E) => (await handleApi(new Request(url, { redirect: "manual", ...init }), e))!;
const loc = (r: Response) => new URL(r.headers.get("Location")!, "https://x.invalid");

let uid = "";
let auth: Record<string, string> = {};
beforeAll(async () => {
  uid = await mkUser();
  const s = await createSession(ctxOf(uid), uid);
  auth = { Cookie: `__Host-eh_sid=${s.token}; __Host-eh_csrf=${s.csrf}`, "x-csrf-token": s.csrf };
});

describe("รายการที่อยู่คงที่", () => {
  it("SITE_URL มาก่อน · https เท่านั้น · ไม่ซ้ำ · ไม่ตั้ง SITE_URL = ว่าง", () => {
    expect(webOrigins(E)).toEqual([ARENA, CHAT]);
    expect(webOrigins({ SITE_URL: ARENA, WEB_ORIGINS: ` ${CHAT}/ , http://chat.aaiixz.com, ${ARENA}, x,` })).toEqual([ARENA, CHAT]);
    expect(webOrigins({ WEB_ORIGINS: CHAT })).toEqual([]);
    expect(isExtraWebOrigin(E, CHAT)).toBe(true);
    for (const o of [ARENA, APP, "http://chat.aaiixz.com", "https://chat.aaiixz.com.evil.test", "null"]) expect(isExtraWebOrigin(E, o)).toBe(false);
  });
  it("origin ที่ใช้ได้ = ของโดเมนที่คำขอเข้ามาเท่านั้น · โฮสต์นอกรายการ = arena (ไม่ใช้ Host ที่ส่งมา)", () => {
    const at = (u: string) => allowedOrigin(E, new Request(`${u}/api/x`));
    expect(at(ARENA)).toBe(ARENA);
    expect(at(CHAT)).toBe(CHAT);
    expect(at(APP)).toBe(APP);
    for (const u of ["https://chat.aaiixz.com:8443", "http://chat.aaiixz.com", "https://evil.test", "https://x.chat.aaiixz.com"]) expect(at(u)).toBe(ARENA);
    expect(allowedOrigin({ ...E, WEB_ORIGINS: undefined }, new Request(`${CHAT}/api/x`))).toBe(ARENA); // เอาออกจากรายการ = เขียนที่ chat ไม่ได้
    expect(pageCsp(at(CHAT))).toContain("connect-src 'self' wss://chat.aaiixz.com");
    expect(pageCsp(at(CHAT))).not.toContain("arena.aaiixz.com");
  });
});

describe("ข้ามโดเมนเขียนไม่ได้ทั้งสองทาง", () => {
  const put = (at: string, origin: string) => call(`${at}/api/me/locale`, { method: "PUT", headers: { ...auth, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ locale: "th" }) });
  it.each([[ARENA, CHAT], [CHAT, ARENA]])("หน้าใน %s เขียนผ่าน %s = 403 csrf_origin แม้มี session และ token ครบ", async (from, to) => {
    const bad = await put(to, from);
    expect(bad.status).toBe(403);
    expect(await bad.json()).toMatchObject({ error: "csrf_origin" });
    expect(bad.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const own = await put(to, to);
    expect(own.status).toBe(200);
    expect(own.headers.get("Access-Control-Allow-Origin")).toBe(to);
  });
  it.each([[ARENA, CHAT], [CHAT, ARENA]])("preflight และอ่านจาก %s ไป %s = ไม่มี CORS", async (from, to) => {
    expect((await call(`${to}/api/me`, { method: "OPTIONS", headers: { Origin: from, "Access-Control-Request-Method": "PATCH" } })).status).toBe(403);
    expect((await call(`${to}/api/zones`, { headers: { Origin: from } })).headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
  it.each([[ARENA, CHAT], [CHAT, ARENA]])("WebSocket: หน้าใน %s ต่อ %s = 403 · โดเมนเดียวกัน = ต่อได้", async (from, to) => {
    const ws = (origin: string) => call(`${to}/api/hub`, { headers: { ...auth, Origin: origin, Upgrade: "websocket" } });
    expect((await ws(from)).status).toBe(403);
    const room = await call(`${to}/api/rt/${encodeURIComponent("channel:x")}`, { headers: { ...auth, Origin: from, Upgrade: "websocket" } });
    expect(room.status).toBe(403);
    expect(await room.json()).toMatchObject({ error: "csrf_origin" });
    const ok = await ws(to);
    expect(ok.status).toBe(101);
    ok.webSocket!.accept();
    ok.webSocket!.close();
  });
});

describe("ล็อกอินที่ chat (Kelvin เลือก ก: SSO เดิมผ่าน app)", () => {
  const start = async (at: string) => {
    const r = await call(`${at}/api/auth/sso/start?next=/friends`);
    return { to: loc(r), cookie: r.headers.getSetCookie()[0] };
  };
  it("เริ่มที่ chat = ส่ง return_to ของ chat ตรงตัวอักษร · arena = ไม่ส่งเหมือนเดิม · cookie host-only", async () => {
    const c = await start(CHAT);
    expect(c.to.origin + c.to.pathname).toBe(`${APP}/_shell/sso`);
    expect(c.to.searchParams.get("return_to")).toBe("https://chat.aaiixz.com/api/auth/sso/callback");
    expect(c.cookie).toMatch(/^__Host-/);
    expect(c.cookie).not.toMatch(/domain=/i);
    expect((await start(ARENA)).to.searchParams.has("return_to")).toBe(false);
  });
  it("กลับมาพร้อม code (aud/iss เดิม) → ได้ session ที่ chat · cookie ไม่มี Domain=", async () => {
    const s = await start(CHAT);
    const state = s.to.searchParams.get("state")!;
    const now = Math.floor(Date.now() / 1000);
    const code = await signSsoCode(KEY, { iss: APP, aud: ARENA, sub: "chat-domain-sub", email: "sso-chat@x.test", email_verified: true, state, iat: now, exp: now + 60, jti: "j" });
    const r = await call(`${CHAT}/api/auth/sso/callback?code=${code}&state=${state}`, { headers: { Cookie: s.cookie.split(";")[0] } });
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).not.toContain("error");
    expect(r.headers.get("Location")).toMatch(/^\/chat\//);
    const sid = r.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sid="))!;
    expect(sid).not.toMatch(/domain=/i);
  });
  it("ปุ่ม Google ที่ chat → SSO · shell ปิด SSO = ไป Google ตรงที่ redirect_uri ของ chat (ไม่วน) · arena → Google ตรงเหมือนเดิม", async () => {
    expect((await call(`${CHAT}/api/auth/google/start?next=/home`)).headers.get("Location")).toBe("/chat/api/auth/sso/start?next=%2Fhome");
    const s = await start(CHAT);
    const back = await call(`${CHAT}/api/auth/sso/callback?error=unavailable&state=${s.to.searchParams.get("state")}`, { headers: { Cookie: s.cookie.split(";")[0] } });
    expect(back.headers.get("Location")).toBe("/chat/api/auth/google/start?direct=1&next=%2Ffriends");
    const g = loc(await call(`${CHAT}/api/auth/google/start?direct=1&next=/friends`));
    expect(g.origin).toBe("https://accounts.google.com");
    expect(g.searchParams.get("redirect_uri")).toBe("https://chat.aaiixz.com/api/auth/callback/google");
    const a = loc(await call(`${ARENA}/api/auth/google/start?next=/home`));
    expect(a.searchParams.get("redirect_uri")).toBe("https://arena.aaiixz.com/api/auth/callback/google");
  });
  it("arena ที่ shell ปิด SSO = กลับหน้าล็อกอินเหมือนเดิม", async () => {
    const s = await start(ARENA);
    const r = await call(`${ARENA}/api/auth/sso/callback?error=unavailable&state=${s.to.searchParams.get("state")}`, { headers: { Cookie: s.cookie.split(";")[0] } });
    expect(r.headers.get("Location")).toBe("/chat/login");
  });
});

describe("ลิงก์ในอีเมลและแจ้งเตือนมาจากรายการคงที่", () => {
  const mail = (at: string, h: Record<string, string> = {}) =>
    call(`${at}/api/auth/email`, { method: "POST", headers: { Origin: at, "Content-Type": "application/json", ...h }, body: JSON.stringify({ email: `m${Math.random()}@x.test` }) });
  it("ขอที่โดเมนไหนได้ลิงก์โดเมนนั้น · X-Forwarded-Host ไม่มีผล · โฮสต์นอกรายการขอไม่ได้", async () => {
    for (const at of [ARENA, CHAT]) {
      const j = (await (await mail(at, { "X-Forwarded-Host": "evil.test", "X-Forwarded-Proto": "http" })).json()) as { devLink: string };
      expect(new URL(j.devLink).origin).toBe(at);
    }
    expect((await mail("https://evil.test")).status).toBe(403);
  });
  it("แจ้งเตือน: สมัครที่ chat เปิดที่ chat · arena/แอป/ของเดิมไม่เปลี่ยน · origin อื่นสมัครไม่ได้ · origin ที่เอาออกแล้ว = arena", () => {
    expect(Push.pushOrigin(E, CHAT, CHAT)).toBe(CHAT);
    expect(Push.pushOrigin(E, ARENA, ARENA)).toBeNull();
    expect(Push.pushOrigin(E, APP, APP)).toBe(APP);
    for (const [o, self] of [[CHAT, ARENA], [ARENA, CHAT], ["https://evil.test", CHAT]]) expect(() => Push.pushOrigin(E, o, self)).toThrow();
    expect(Push.pushUrl(E, CHAT, "/c/1", ARENA)).toBe(`${CHAT}/chat/c/1`);
    expect(Push.pushUrl(E, null, "/c/1", ARENA)).toBe("/chat/c/1");
    expect(Push.pushUrl(E, APP, "/c/1", ARENA)).toBe(`${APP}/chat/c/1`);
    expect(Push.pushUrl({ ...E, WEB_ORIGINS: "" }, CHAT, "/c/1", ARENA)).toBe(`${ARENA}/chat/c/1`);
  });
  it("สแกน QR ลิงก์เพิ่มเพื่อนของ chat ได้ · โดเมนคล้ายไม่ได้", () => {
    const t = "abcdefghijklmnop";
    expect(inviteToken(`${CHAT}/chat/f/${t}`)).toBe(t);
    for (const u of [`http://chat.aaiixz.com/chat/f/${t}`, `https://chat.aaiixz.com.evil.test/f/${t}`, `https://x@chat.aaiixz.com/f/${t}`]) expect(inviteToken(u)).toBeNull();
  });
});

describe("assetlinks", () => {
  const FP = Array.from({ length: 32 }, () => "AB").join(":");
  it("200 application/json ไม่ redirect · ค่าผิดรูปไม่เผยแพร่ · ไม่ตั้ง = ไม่มี", async () => {
    const r = assetLinks(`${FP}, x ,${FP.slice(3)}`)!;
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/json");
    expect(await r.json()).toEqual([{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.aaiixz.arena", sha256_cert_fingerprints: [FP] } }]);
    expect(assetLinks(undefined)).toBeNull();
    expect(assetLinks("x")).toBeNull();
  });
  it("production ตั้งลายนิ้วมือครบ 4 ค่า (ตัวจริงเทียบกับ app ใน smoke)", async () => {
    const v = /"ANDROID_CERT_SHA256": "([^"]+)"/.exec(wrangler)![1];
    const j = (await assetLinks(v)!.json()) as [{ target: { sha256_cert_fingerprints: string[] } }];
    expect(j[0].target.sha256_cert_fingerprints).toEqual(v.split(","));
    expect(v.split(",")).toHaveLength(4);
  });
});

describe("ตัวตรวจก่อน deploy: DNS ของคนอื่น = หยุด", () => {
  const added = { added: [{ hostname: HOST }], conflicting: [] };
  const ok = { domains: [], changeset: added, dns: [] };
  it("ว่างจริง = ผ่าน · เป็นของ Worker นี้อยู่แล้ว = ผ่าน", () => {
    expect(domainVerdict(ok)).toMatchObject({ ok: true, ours: false });
    expect(domainVerdict({ domains: [{ hostname: HOST, service: WORKER }], changeset: null, dns: null })).toMatchObject({ ok: true, ours: true });
  });
  it.each([
    ["มี DNS record อื่น", { ...ok, changeset: { added: [], conflicting: [{ hostname: HOST }] } }],
    ["ชนทั้งที่บอกว่าเพิ่มใหม่", { ...ok, changeset: { ...added, conflicting: [{ hostname: HOST }] } }],
    ["เป็นของ Worker อื่น", { ...ok, domains: [{ hostname: HOST, service: "other" }] }],
    ["มี DNS ตอบจากข้างนอก", { ...ok, dns: ["A 192.0.2.1"] }],
    ["อ่านรายการโดเมนไม่ได้", { ...ok, domains: null }],
    ["อ่านแผนไม่ได้", { ...ok, changeset: null }],
    ["ถาม DNS ไม่ได้", { ...ok, dns: null }],
    ["คำตอบไม่พูดถึงชื่อนี้", { ...ok, changeset: {} }],
  ])("%s = หยุด", (_n, s) => {
    expect(domainVerdict(s as Parameters<typeof domainVerdict>[0]).ok).toBe(false);
  });
  it("shell 1ก: 302 ที่จำทางกลับ chat = พร้อม · 400/ที่อื่น = ไม่พร้อม", () => {
    expect(shellReady(302, "/me?sso=s&sso_to=chat-site")).toBe(true);
    expect(shellReady(302, `${CALLBACK}?error=unavailable&state=s`)).toBe(true);
    expect(shellReady(400, null)).toBe(false);
    expect(shellReady(302, "/me?sso=s&sso_to=chat")).toBe(false);
    expect(shellReady(302, "https://evil.test/me?sso_to=chat-site")).toBe(false);
  });
  it("workflow: ตรวจก่อนติดตั้ง/D1/deploy · ทุกทางที่ deploy production ตรวจ · smoke สองโดเมน", () => {
    const at = (s: string) => deployWf.indexOf(s);
    expect(at("chat-domain-check.mjs")).toBeGreaterThan(0);
    for (const s of ["pnpm install", "ci-wrangler-config.mjs", "d1-migrate.sh", "wrangler deploy --env production"]) expect(at("chat-domain-check.mjs")).toBeLessThan(at(s));
    expect(at("smoke-chat-domain.sh")).toBeGreaterThan(at("wrangler deploy --env production"));
    expect(deployWf).toContain("smoke-production.sh https://arena.aaiixz.com");
    expect(deployWf).toContain("smoke-production.sh https://chat.aaiixz.com");
    expect(moveWf.indexOf("chat-domain-check.mjs")).toBeLessThan(moveWf.indexOf("deploy() {"));
    expect(moveWf).toContain("chat-domain-check.mjs");
  });
});

describe("wrangler.jsonc production", () => {
  const prod = wrangler.slice(wrangler.indexOf('"production": {'));
  it("arena ยังเป็นตัวหลัก · chat = custom domain ของ Worker เดิม · ชื่อ Worker/route ของแอปไม่เปลี่ยน", () => {
    expect(prod).toContain(`"name": "${WORKER}"`);
    expect(prod).toContain('"SITE_URL": "https://arena.aaiixz.com"');
    expect(prod).toContain('"WEB_ORIGINS": "https://chat.aaiixz.com"');
    for (const d of ["arena.aaiixz.com", HOST]) expect(prod).toContain(`{ "pattern": "${d}", "custom_domain": true }`);
    expect(prod).toContain('{ "pattern": "app.aaiixz.com/chat*", "zone_name": "aaiixz.com" }');
  });
});
