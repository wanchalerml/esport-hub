/** #esport-preview: ล็อกอินทดสอบเฉพาะ preview — production ปิดเสมอ */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { PREVIEW_ACCOUNTS, previewLoginEnabled } from "../src/server/auth/preview-login";

const SECRET = "test-preview-secret-0123456789abcdef";
const post = (host: string, b: unknown) =>
  SELF.fetch(`https://${host}/api/auth/preview-login`, { method: "POST", headers: { Origin: `https://${host}`, "Content-Type": "application/json" }, body: JSON.stringify(b) });

describe("preview login", () => {
  it("เปิดเฉพาะ workers.dev/localhost + มี secret ≥ 24 ตัว · aaiixz.com ปิดเสมอ", () => {
    const ok = { PREVIEW_LOGIN_SECRET: SECRET };
    expect(previewLoginEnabled(ok, "esport-hub-preview.x.workers.dev")).toBe(true);
    expect(previewLoginEnabled(ok, "localhost:8787")).toBe(true);
    expect(previewLoginEnabled({}, "esport-hub-preview.x.workers.dev")).toBe(false);
    expect(previewLoginEnabled({ PREVIEW_LOGIN_SECRET: "short" }, "a.workers.dev")).toBe(false);
    expect(previewLoginEnabled(ok, "arena.aaiixz.com")).toBe(false);
    expect(previewLoginEnabled(ok, "evil.com")).toBe(false);
    expect(previewLoginEnabled({ ...ok, SITE_URL: "https://arena.aaiixz.com" }, "aaiixz-arena.x.workers.dev")).toBe(false);
    // #preview-test-account: ARENA_ENV=production ปิดตายแม้ host/secret ผ่าน
    expect(previewLoginEnabled({ ...ok, ARENA_ENV: "production" }, "esport-hub-preview.x.workers.dev")).toBe(false);
  });

  it("secret ผิด = 403 · ถูก = ได้ cookie + บัญชีอีเมลยืนยันแล้ว + audit · host production = 404", async () => {
    const [A] = PREVIEW_ACCOUNTS;
    expect((await post("example.com", { email: A.email, secret: "wrong-wrong-wrong-wrong-wrong" })).status).toBe(403);
    expect((await post("arena.aaiixz.com", { email: A.email, secret: SECRET })).status).toBe(404);
    // อีเมลอื่นนอก fixture = ปฏิเสธ (ไม่สร้างบัญชีใหม่ตามใจ)
    expect((await post("example.com", { email: "t1@preview.test", secret: SECRET })).status).toBe(403);
    const r = await post("example.com", { email: A.email.toUpperCase(), secret: SECRET });
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie().some((c) => c.startsWith("__Host-eh_sid="))).toBe(true);
    const u = await env.DB.prepare("SELECT id, email_verified FROM users WHERE email = ?").bind(A.email).first<{ id: string; email_verified: number }>();
    expect(u?.email_verified).toBe(1);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'preview_login' AND actor_id = ?").bind(u!.id).first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM traffic_sessions WHERE user_id = ?").bind(u!.id).first()).toMatchObject({ n: 1 });
  });

  it("#preview-test-account: 2 บัญชี onboard แล้ว (ผู้ใหญ่) · เป็นเพื่อนกัน · ไม่ใช่แอดมินแม้เคยถูกเพิ่ม · GET บน production = 404", async () => {
    const [A, B] = PREVIEW_ACCOUNTS;
    expect((await post("example.com", { email: B.email, secret: SECRET })).status).toBe(200);
    expect((await post("example.com", { email: A.email, secret: SECRET })).status).toBe(200);
    const ids = await Promise.all(PREVIEW_ACCOUNTS.map(async (a) => (await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(a.email).first<{ id: string }>())!.id));
    const prof = await env.DB.prepare("SELECT username, age_group FROM profiles WHERE id = ?").bind(ids[1]).first<{ username: string; age_group: string }>();
    expect(prof?.username).toBe(B.username);
    const [x, y] = ids[0] < ids[1] ? ids : [ids[1], ids[0]];
    expect(await env.DB.prepare("SELECT 1 AS f FROM friendships WHERE user_a = ? AND user_b = ?").bind(x, y).first()).toEqual({ f: 1 });
    await env.DB.prepare("INSERT INTO app_admins (user_id, created_at) VALUES (?, 0) ON CONFLICT DO NOTHING").bind(ids[0]).run();
    expect((await post("example.com", { email: A.email, secret: SECRET })).status).toBe(200);
    expect(await env.DB.prepare("SELECT 1 FROM app_admins WHERE user_id = ?").bind(ids[0]).first()).toBeNull();
    expect((await SELF.fetch("https://arena.aaiixz.com/api/auth/preview-login")).status).toBe(404);
    expect((await SELF.fetch("https://example.com/api/auth/preview-login")).status).toBe(200);
  });
});
