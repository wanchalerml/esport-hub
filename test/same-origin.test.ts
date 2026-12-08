/**
 * #arena-chat-same-origin (Kelvin 8 ธ.ค. 19:53 · Android หน้าต่างซ้อน) — แชทอยู่ใต้ /chat · app.aaiixz.com/chat/* = origin ของ shell
 */
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { BASE_PATH, stripBase, withBase } from "@/lib/base-path";
import { allowedOrigin } from "@/server/security";
import { langCookie, langCookieValue } from "@/server/http";
import type { Env } from "@/server/env";

const PROD = { SITE_URL: "https://arena.aaiixz.com" } as unknown as Env;

describe("#arena-chat-same-origin", () => {
  it("ฝั่ง client เรียก API ผ่าน /chat/api เสมอ (กัน /api/... ตกหล่นแบบ /share ที่ 404 หลัง basePath)", () => {
    const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx", "../src/lib/**/*.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const bad = Object.entries(src).flatMap(([f, s]) => (!f.endsWith("/base-path.ts") && /["'`]\/api\//.test(s) ? [f] : []));
    expect(bad).toEqual([]);
  });

  it("withBase/stripBase: เติม /chat ครั้งเดียว · URL เต็ม/// คืนเดิม", () => {
    expect(BASE_PATH).toBe("/chat");
    expect(withBase("/api/x?y=1")).toBe("/chat/api/x?y=1");
    expect(withBase("/chat/home")).toBe("/chat/home");
    expect(withBase("/chat")).toBe("/chat");
    expect(withBase("/chatroom")).toBe("/chat/chatroom");
    expect(withBase("https://x.test/a")).toBe("https://x.test/a");
    expect(withBase("//evil.test/a")).toBe("//evil.test/a");
    expect(stripBase("/chat/api/x")).toBe("/api/x");
    expect(stripBase("/api/x")).toBe("/api/x");
  });

  it("origin ที่ยอมรับ: arena + app.aaiixz.com (มาทาง Worker route /chat*) · โฮสต์อื่น = arena", () => {
    expect(allowedOrigin(PROD, new Request("https://arena.aaiixz.com/api/x"))).toBe("https://arena.aaiixz.com");
    expect(allowedOrigin(PROD, new Request("https://app.aaiixz.com/api/x"))).toBe("https://app.aaiixz.com");
    expect(allowedOrigin(PROD, new Request("https://evil.aaiixz.com/api/x"))).toBe("https://arena.aaiixz.com");
    expect(allowedOrigin({ ...PROD, SHELL_ORIGIN: "https://shell.test" } as Env, new Request("https://app.aaiixz.com/api/x"))).toBe("https://arena.aaiixz.com");
  });

  it("API ใต้ /chat/api ใช้ได้ · redirect ไปหน้าเว็บมี /chat", async () => {
    const r = await SELF.fetch("https://arena.test/chat/api/auth/session");
    expect(r.status).toBe(200);
    const s = await SELF.fetch("https://arena.test/chat/api/auth/sso/start?next=/friends", { redirect: "manual" });
    expect(s.status).toBe(302);
    const loc = new URL(s.headers.get("Location")!);
    expect(loc.origin + loc.pathname).toBe("https://app.aaiixz.com/_shell/sso");
    expect(loc.searchParams.has("return_to")).toBe(false); // arena: callback เดิมของสัญญา
  });

  it("SSO จาก app.aaiixz.com/chat: ขอ shell ส่งกลับ /chat/api/auth/sso/callback ของ origin เดียวกัน", async () => {
    const s = await SELF.fetch("https://app.aaiixz.com/chat/api/auth/sso/start?next=/home", { redirect: "manual" });
    expect(s.status).toBe(302);
    const loc = new URL(s.headers.get("Location")!);
    expect(loc.searchParams.get("return_to")).toBe("https://app.aaiixz.com/chat/api/auth/sso/callback");
    expect(s.headers.get("Set-Cookie")).toMatch(/^__Host-eh_sso_state=/);
  });

  it("app.aaiixz.com/chat: ปุ่ม Google → SSO ของ shell (redirect_uri ของ Google อยู่ที่ arena เท่านั้น)", async () => {
    const s = await SELF.fetch("https://app.aaiixz.com/chat/api/auth/google/start?next=/home", { redirect: "manual" });
    expect(s.status).toBe(302);
    expect(s.headers.get("Location")).toBe("/chat/api/auth/sso/start?next=%2Fhome");
  });
  it("ภาษา (สัญญา nav.js §7): arena_lang ของแอปมาก่อน lang · บน app.aaiixz.com คุกกี้ lang = Path=/chat", () => {
    expect(langCookie("vi")).toContain("Path=/;");
    expect(langCookie("vi", true)).toContain("Path=/chat;");
    expect(langCookieValue(new Request("https://app.aaiixz.com/chat/api/x", { headers: { Cookie: "lang=th; arena_lang=lo" } }))).toBe("lo");
    expect(langCookieValue(new Request("https://arena.aaiixz.com/api/x", { headers: { Cookie: "lang=th" } }))).toBe("th");
  });
});
