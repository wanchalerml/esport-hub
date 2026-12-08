/** #esport-name: cookie host-only, CORS/CSRF เฉพาะ origin ของ arena, CSP */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { sameOrigin } from "../src/server/http";
import { allowedOrigin, pageCsp } from "../src/server/security";

const ORIGIN = "https://example.com";
const ARENA = "https://arena.aaiixz.com";
const prod = { ...env, SITE_URL: ARENA };

describe("cookie host-only", () => {
  it("cookie session/CSRF เป็น __Host- ไม่มี Domain= (ไม่แชร์กับ *.aaiixz.com)", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "cookie@x.test" }) });
    const { devLink } = (await r.json()) as { devLink: string };
    const cookies = (await SELF.fetch(devLink, { redirect: "manual" })).headers.getSetCookie();
    expect(cookies.length).toBe(2);
    for (const c of cookies) {
      expect(c).toMatch(/^__Host-eh_(sid|csrf)=/);
      expect(c).not.toMatch(/domain=/i);
      expect(c).toMatch(/; Path=\//);
      expect(c).toMatch(/; Secure/);
    }
  });
});

describe("origin ของ arena เท่านั้น", () => {
  it("production: Origin อื่น (รวมเกม aaiixz.com และ workers.dev) ถูกปฏิเสธ", () => {
    const req = (origin: string) => new Request(`${ARENA}/api/servers`, { method: "POST", headers: { Origin: origin } });
    expect(allowedOrigin(prod, req(ARENA))).toBe(ARENA);
    expect(sameOrigin(prod, req(ARENA))).toBe(true);
    expect(sameOrigin(prod, req("https://aaiixz.com"))).toBe(false);
    expect(sameOrigin(prod, req("https://www.aaiixz.com"))).toBe(false);
    expect(sameOrigin(prod, req("https://esport-hub-preview.x.workers.dev"))).toBe(false);
  });

  it("CORS preflight: origin อื่น 403 · origin ตัวเอง 204 + ACAO เฉพาะ origin นั้น", async () => {
    const evil = await SELF.fetch(`${ORIGIN}/api/servers`, { method: "OPTIONS", headers: { Origin: "https://aaiixz.com" } });
    expect(evil.status).toBe(403);
    expect(evil.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const ok = await SELF.fetch(`${ORIGIN}/api/servers`, { method: "OPTIONS", headers: { Origin: ORIGIN } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });

  it("GET จาก origin อื่นไม่มี ACAO (เบราว์เซอร์อ่านไม่ได้) · ไม่มี wildcard", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/zones`, { headers: { Origin: "https://aaiixz.com" } });
    expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const same = await SELF.fetch(`${ORIGIN}/api/zones`, { headers: { Origin: ORIGIN } });
    expect(same.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(same.headers.get("Vary")).toContain("Origin");
  });
});

describe("CSP", () => {
  it("API: default-src 'none' + frame-ancestors 'none'", async () => {
    const csp = (await SELF.fetch(`${ORIGIN}/api/zones`)).headers.get("Content-Security-Policy")!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });
  it("หน้าเว็บ: เชื่อมต่อได้เฉพาะ self + wss ของ arena · ห้ามฝัง iframe · ไม่มี *", () => {
    const csp = pageCsp(ARENA);
    expect(csp).toContain("connect-src 'self' wss://arena.aaiixz.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/\s\*(\s|;|$)/);
  });
  it("#esport-voice-play-bug: เล่นเสียงจาก blob: ได้ (media-src) · ไม่เปิดกว้างกว่า self + blob:", () => {
    const media = pageCsp(ARENA).split("; ").find((d) => d.startsWith("media-src "));
    expect(media).toBe("media-src 'self' blob:");
  });
});
