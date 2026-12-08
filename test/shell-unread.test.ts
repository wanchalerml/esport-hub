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
    const b = (await r.json()) as { total: number; rooms_unread: number; exact: boolean; top: Record<string, unknown>[] };
    expect(b).toMatchObject({ total: 3, rooms_unread: 1, exact: true });
    expect(b.top).toEqual([{ room, kind: "channel", title: "Unread Srv", unread: 3, last_at: expect.any(Number) }]);
    expect(JSON.stringify(b)).not.toContain("secret");
  });

  it("ข้อความของตัวเองไม่นับ", async () => {
    const r = await SELF.fetch(URL_, { headers: { Cookie: (await cookie(owner)).Cookie, Origin: SHELL } });
    expect(await r.json()).toEqual({ total: 0, rooms_unread: 0, exact: true, top: [] });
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
    expect(ok.headers.get("Access-Control-Allow-Methods")).toBe("GET");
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
