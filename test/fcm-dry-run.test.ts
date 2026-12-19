/** #fcm-dry-run-validation: validate_only ไป token ของ super admin เอง · รหัส + project_id · ไม่ส่งถึงเครื่อง · ไม่ลบ token · ไม่มี token/secret ในผล */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { fcmDryRunForAdmin } from "../src/server/services/fcm-health";
import { registerFcm } from "../src/server/services/push";
import { run } from "../src/server/db";
import { ctxOf, mkUser } from "./helpers";

async function sa() {
  const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
  let bin = "";
  for (const x of der) bin += String.fromCharCode(x);
  return JSON.stringify({ type: "service_account", project_id: "arena-proj", client_email: "f@arena-proj.iam.gserviceaccount.com", private_key: `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n` });
}
const tok = (t: string) => `${t}:APA91b${"z".repeat(140)}`;
const RAW = "RAW-GOOGLE-MSG";
function google(send: () => Response, tokenOk = true) {
  const bodies: string[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://oauth2.googleapis.com/token") return tokenOk ? Response.json({ access_token: "ya29.x", expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
    if (url.startsWith("https://fcm.googleapis.com/v1/projects/arena-proj/")) {
      bodies.push(String(init?.body));
      return send();
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return { f, bodies };
}
async function superAdmin(secret?: string) {
  const s = await mkUser();
  await run(env.DB, "INSERT INTO app_admins (user_id, is_super, created_at) VALUES (?, 1, 0)", s);
  const c = ctxOf(s);
  return { s, ctx: { ...c, env: { ...c.env, FCM_SERVICE_ACCOUNT: secret } } };
}

describe("#fcm-dry-run-validation", () => {
  it("ok: validate_only:true ไปทุก token ของ admin เอง · ไม่มี token/secret ในผล · project_id แสดง", async () => {
    const { s, ctx } = await superAdmin(await sa());
    const t = tok("ok1");
    await registerFcm(ctxOf(s), { token: t, app: "com.aaiixz.arena", ver: "1.0.50" });
    const g = google(() => Response.json({ name: "x" }));
    const r = await fcmDryRunForAdmin(ctx, g.f);
    expect(r).toMatchObject({ status: "ok", project: "arena-proj", devices: [{ app: "com.aaiixz.arena", ver: "1.0.50", ok: true }] });
    expect(JSON.parse(g.bodies[0])).toMatchObject({ validate_only: true, message: { token: t } });
    expect(JSON.stringify(r)).not.toMatch(/PRIVATE|ya29|iam\.gserviceaccount/);
    expect(JSON.stringify(r)).not.toContain(t);
  });

  it("SENDER_ID_MISMATCH / UNREGISTERED = แสดงรหัส · ไม่ลบ token · ไม่มีข้อความดิบ", async () => {
    const { s, ctx } = await superAdmin(await sa());
    const t = tok("bad1");
    await registerFcm(ctxOf(s), { token: t, app: "com.aaiixz.arena", ver: "1.0.50" });
    const mk = (status: number, st: string, code: string) => () =>
      Response.json({ error: { code: status, status: st, message: RAW, details: [{ errorCode: code }] } }, { status });
    const r1 = await fcmDryRunForAdmin(ctx, google(mk(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH")).f);
    expect(r1).toMatchObject({ status: "send_failed", project: "arena-proj", devices: [{ ok: false, http: 403, code: "SENDER_ID_MISMATCH" }] });
    const r2 = await fcmDryRunForAdmin(ctx, google(mk(404, "NOT_FOUND", "UNREGISTERED")).f);
    expect(r2.devices[0]).toMatchObject({ ok: false, code: "UNREGISTERED" });
    expect(JSON.stringify([r1, r2])).not.toContain(RAW);
    const left = await env.DB.prepare("SELECT COUNT(*) n FROM fcm_tokens WHERE user_id = ?").bind(s).first<{ n: number }>();
    expect(left!.n).toBe(1); // ไม่ลบ
  });

  it("no_secret / auth_failed / no_devices", async () => {
    expect((await fcmDryRunForAdmin((await superAdmin()).ctx, google(() => Response.json({})).f)).status).toBe("no_secret");
    const a = await superAdmin(await sa());
    expect(await fcmDryRunForAdmin(a.ctx, google(() => Response.json({}), false).f)).toMatchObject({ status: "auth_failed", http: 400, project: "arena-proj" });
    expect((await fcmDryRunForAdmin(a.ctx, google(() => Response.json({})).f)).status).toBe("no_devices");
  });

  it("สิทธิ์: super admin เท่านั้น · POST ต้องมี csrf", async () => {
    const u = await mkUser();
    await expect(fcmDryRunForAdmin(ctxOf(u))).rejects.toMatchObject({ code: "super_admin_only" });
    const sess = await createSession(ctxOf(u), u);
    const noCsrf = await SELF.fetch("https://example.com/api/admin/fcm-dry-run", { method: "POST", headers: { Cookie: `__Host-eh_sid=${sess.token}`, Origin: "https://example.com" } });
    expect(noCsrf.status).toBe(403);
    const r = await SELF.fetch("https://example.com/api/admin/fcm-dry-run", { method: "POST", headers: { Cookie: `__Host-eh_sid=${sess.token}`, "x-csrf-token": sess.csrf, Origin: "https://example.com" } });
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe("super_admin_only");
  });
});
