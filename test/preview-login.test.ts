/** #esport-preview: ล็อกอินทดสอบเฉพาะ preview — production ปิดเสมอ */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { previewLoginEnabled } from "../src/server/auth/preview-login";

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
  });

  it("secret ผิด = 403 · ถูก = ได้ cookie + บัญชีอีเมลยืนยันแล้ว + audit · host production = 404", async () => {
    expect((await post("example.com", { email: "t1@preview.test", secret: "wrong-wrong-wrong-wrong-wrong" })).status).toBe(403);
    expect((await post("arena.aaiixz.com", { email: "t1@preview.test", secret: SECRET })).status).toBe(404);
    const r = await post("example.com", { email: "T1@preview.test", secret: SECRET });
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie().some((c) => c.startsWith("__Host-eh_sid="))).toBe(true);
    expect(((await r.json()) as { next: string }).next).toContain("/onboarding");
    const u = await env.DB.prepare("SELECT id, email_verified FROM users WHERE email = 't1@preview.test'").first<{ id: string; email_verified: number }>();
    expect(u?.email_verified).toBe(1);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'preview_login' AND actor_id = ?").bind(u!.id).first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM traffic_sessions WHERE user_id = ?").bind(u!.id).first()).toMatchObject({ n: 1 });
  });
});

describe("EVAL_LOGIN_SECRET (#esport-voice-ai-quality)", () => {
  it("ใช้แทน PREVIEW_LOGIN_SECRET ได้ · สั้นเกิน = ไม่นับ · production ปิดเสมอ", () => {
    const ev = { EVAL_LOGIN_SECRET: "eval-secret-0123456789abcdef-xyz" };
    expect(previewLoginEnabled(ev, "esport-hub-preview.x.workers.dev")).toBe(true);
    expect(previewLoginEnabled({ EVAL_LOGIN_SECRET: "short" }, "a.workers.dev")).toBe(false);
    expect(previewLoginEnabled(ev, "arena.aaiixz.com")).toBe(false);
    expect(previewLoginEnabled({ ...ev, SITE_URL: "https://arena.aaiixz.com" }, "x.workers.dev")).toBe(false);
  });
});

describe("EVAL_LOGIN_SECRET ไม่นับเพดานสมัคร/IP (#esport-voice-ai-quality-eval-fix)", () => {
  const EVAL = "eval-secret-0123456789abcdef-xyz";
  const run = async (email: string, secret: string, extra: Record<string, string> = {}) => {
    const { previewLogin } = await import("../src/server/auth/preview-login");
    const { makeCtx } = await import("../src/server/ctx");
    const e = { ...env, EVAL_LOGIN_SECRET: EVAL, PREVIEW_LOGIN_SECRET: SECRET, SIGNUP_PER_IP_DAY: "1", ...extra };
    return previewLogin(makeCtx(e, null, "203.0.113.77"), new Request("https://example.com/api/auth/preview-login"), { email, secret });
  };
  it("eval secret + @eval.aaiixz.test สร้างบัญชีใหม่ได้เกินเพดาน · PREVIEW secret ยังติดเพดาน · eval secret กับอีเมลอื่น = 403", async () => {
    for (let i = 0; i < 3; i++) expect(await run(`cap${i}@eval.aaiixz.test`, EVAL)).toBeTruthy();
    await run("p1@preview.test", SECRET); // ใช้เพดาน 1 ของ IP นี้
    await expect(run("p2@preview.test", SECRET)).rejects.toMatchObject({ message: "signup_ip_limit" });
    await expect(run("someone@gmail.com", EVAL)).rejects.toMatchObject({ message: "preview_login_denied" });
  });
});
