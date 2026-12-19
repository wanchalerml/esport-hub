/** #fcm-secret-smoke: ตรวจ FCM_SERVICE_ACCOUNT จริง (Google จำลองที่ fetch) · คืนแค่สถานะ ไม่หลุดค่า secret · สิทธิ์ super admin / Bearer deploy key */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { checkFcm, fcmHealthForAdmin, FCM_HEALTH_TOPIC } from "../src/server/services/fcm-health";
import { run } from "../src/server/db";
import { ctxOf, mkUser } from "./helpers";

async function serviceAccount() {
  const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
  let bin = "";
  for (const x of der) bin += String.fromCharCode(x);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({ type: "service_account", project_id: "arena-test", client_email: "fcm@arena-test.iam.gserviceaccount.com", private_key: pem, token_uri: "https://evil.example/token" });
}

type Call = { url: string; body: string; auth: string | null };
function google(o: { token?: number; send?: number } = {}) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: String(init?.body), auth: new Headers(init?.headers).get("authorization") });
    if (url === "https://oauth2.googleapis.com/token")
      return (o.token ?? 200) === 200 ? Response.json({ access_token: "ya29.health", expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: o.token });
    if (url.startsWith("https://fcm.googleapis.com/v1/projects/arena-test/messages:send"))
      return (o.send ?? 200) === 200 ? Response.json({ name: "projects/arena-test/messages/fake_message_id" }) : Response.json({ error: { status: "PERMISSION_DENIED" } }, { status: o.send });
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return { f, calls };
}

describe("#fcm-secret-smoke", () => {
  it("ok = แลก token กับ Google จริง (ไม่ใช้ token_uri ใน JSON) + validate_only ไป topic ทดสอบ (ไม่มีใครได้รับ) · ทุกครั้งแลกใหม่", async () => {
    const SA = await serviceAccount();
    const g = google();
    expect(await checkFcm({ FCM_SERVICE_ACCOUNT: SA }, g.f)).toEqual({ status: "ok" });
    expect(g.calls.map((c) => c.url)).toEqual(["https://oauth2.googleapis.com/token", "https://fcm.googleapis.com/v1/projects/arena-test/messages:send"]);
    const sent = JSON.parse(g.calls[1].body);
    expect(sent).toEqual({ validate_only: true, message: { topic: FCM_HEALTH_TOPIC, data: { t: "health" }, android: { priority: "NORMAL", ttl: "0s" } } });
    expect(sent.message.token).toBeUndefined();
    expect(g.calls[1].auth).toBe("Bearer ya29.health");
    await checkFcm({ FCM_SERVICE_ACCOUNT: SA }, g.f);
    expect(g.calls.filter((c) => c.url.includes("oauth2"))).toHaveLength(2); // ไม่ใช้ cache
  });

  it("no_secret / auth_failed (JSON ผิด · Google ปฏิเสธ) / send_failed · ผลไม่มีค่า secret/project/อีเมล", async () => {
    const SA = await serviceAccount();
    expect(await checkFcm({}, google().f)).toEqual({ status: "no_secret" });
    expect(await checkFcm({ FCM_SERVICE_ACCOUNT: "{not json" }, google().f)).toEqual({ status: "auth_failed" });
    expect(await checkFcm({ FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "x" }) }, google().f)).toEqual({ status: "auth_failed" });
    expect(await checkFcm({ FCM_SERVICE_ACCOUNT: SA.replace(/MII[A-Za-z0-9+/]{20}/, "MIIbroken") }, google().f)).toEqual({ status: "auth_failed" });
    const bad = google({ token: 400 });
    expect(await checkFcm({ FCM_SERVICE_ACCOUNT: SA }, bad.f)).toEqual({ status: "auth_failed", http: 400 });
    expect(bad.calls).toHaveLength(1);
    const denied = await checkFcm({ FCM_SERVICE_ACCOUNT: SA }, google({ send: 403 }).f);
    expect(denied).toEqual({ status: "send_failed", http: 403 });
    const down = await checkFcm({ FCM_SERVICE_ACCOUNT: SA }, (async () => { throw new Error("net"); }) as unknown as typeof fetch);
    expect(down).toEqual({ status: "auth_failed" });
    for (const r of [denied, down]) expect(JSON.stringify(r)).not.toMatch(/PRIVATE|arena-test|iam\.gserviceaccount|ya29/);
  });

  it("สิทธิ์: super admin เท่านั้น (แอดมินธรรมดา/ผู้ใช้ = 403) · Bearer REPORT_DEPLOY_KEY ผิด/ไม่มี = 401 (ค่าถูก = ตรวจใน report-auto-close.test deployKeyOk)", async () => {
    const u = await mkUser();
    await expect(fcmHealthForAdmin(ctxOf(u), google().f)).rejects.toMatchObject({ code: "super_admin_only" });
    await run(env.DB, "INSERT INTO app_admins (user_id, is_super, created_at) VALUES (?, 0, 0)", u);
    await expect(fcmHealthForAdmin(ctxOf(u), google().f)).rejects.toMatchObject({ code: "super_admin_only" });
    const s = await mkUser();
    await run(env.DB, "INSERT INTO app_admins (user_id, is_super, created_at) VALUES (?, 1, 0)", s);
    expect(await fcmHealthForAdmin({ ...ctxOf(s), env: { ...ctxOf(s).env, FCM_SERVICE_ACCOUNT: undefined } }, google().f)).toEqual({ status: "no_secret" });

    const sess = await createSession(ctxOf(u), u);
    const r403 = await SELF.fetch("https://example.com/api/admin/fcm-health", { headers: { Cookie: `__Host-eh_sid=${sess.token}` } });
    expect(r403.status).toBe(403);
    expect((await SELF.fetch("https://example.com/api/internal/fcm/health")).status).toBe(401);
    expect((await SELF.fetch("https://example.com/api/internal/fcm/health", { headers: { Authorization: "Bearer wrong-wrong-wrong-wrong-wrong-wrong-x" } })).status).toBe(401);
    vi.restoreAllMocks();
  });

  it("#fcm-health-project-id: หน้า admin ได้ project_id เท่านั้น (ไม่มี client_email/private_key/private_key_id) · ไม่ใช่ super admin = 403", async () => {
    const SA = (await serviceAccount()).replace('"type"', '"private_key_id":"KEYID-SECRET-123","type"');
    const s = await mkUser();
    await run(env.DB, "INSERT INTO app_admins (user_id, is_super, created_at) VALUES (?, 1, 0)", s);
    const c = ctxOf(s);
    const r = await fcmHealthForAdmin({ ...c, env: { ...c.env, FCM_SERVICE_ACCOUNT: SA } }, google().f);
    expect(r).toEqual({ status: "ok", project: "arena-test" });
    expect(JSON.stringify(r)).not.toMatch(/private_key|client_email|iam\.gserviceaccount|KEYID-SECRET|PRIVATE/);
    const u = await mkUser();
    await expect(fcmHealthForAdmin({ ...ctxOf(u), env: { ...ctxOf(u).env, FCM_SERVICE_ACCOUNT: SA } }, google().f)).rejects.toMatchObject({ code: "super_admin_only" });
  });
});
