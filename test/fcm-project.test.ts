/** #fcm-project-endpoint (superapp-v41-02): GET /api/push/fcm-project · ไม่มีฟิลด์ลับ · match true/false · validate_only เฉพาะ token ของตัวเอง · ≤6/นาที/IP · CORS shell */
import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { resetFcmCache } from "../src/server/push/fcm";
import { FCM_EXPECTED_PROJECT, fcmProject, fcmProjectRateOk, resetFcmProjectState } from "../src/server/services/fcm-health";
import { registerFcm } from "../src/server/services/push";
import { ctxOf, mkUser } from "./helpers";
import deployWf from "../.github/workflows/deploy-production.yml?raw";

const ORIGIN = "https://example.com";
const SHELL = "https://app.aaiixz.com";
const SECRET_RE = /private_key|client_email|PRIVATE KEY|iam\.gserviceaccount|ya29|APA91b|KEYID-SECRET/;
let PEM = "";
async function sa(project: string) {
  if (!PEM) {
    const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
    let bin = "";
    for (const x of der) bin += String.fromCharCode(x);
    PEM = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  }
  return JSON.stringify({ type: "service_account", project_id: project, private_key_id: "KEYID-SECRET-1", client_email: `f@${project}.iam.gserviceaccount.com`, private_key: PEM });
}
const tok = (t: string) => `${t}:APA91b${"q".repeat(140)}`;
let sends: { url: string; body: Record<string, unknown> }[] = [];
let reply: () => Response = () => Response.json({ name: "x" });
const google = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "ya29.p", expires_in: 3600 });
  if (url.startsWith("https://fcm.googleapis.com/v1/")) {
    sends.push({ url, body: JSON.parse(String(init?.body)) });
    return reply();
  }
  return new Response("unexpected", { status: 500 });
}) as typeof fetch;

beforeEach(() => {
  resetFcmProjectState();
  resetFcmCache();
  sends = [];
  reply = () => Response.json({ name: "x" });
});
afterEach(() => vi.restoreAllMocks());

describe("#fcm-project-endpoint", () => {
  it("ไม่ล็อกอิน: {project_id, expected, match, checked_at} เท่านั้น · match true/false · ไม่ยิง FCM · ไม่มีฟิลด์ลับ", async () => {
    const good = await fcmProject(makeCtx({ ...env, FCM_SERVICE_ACCOUNT: await sa("hashbx-apps") } as Env, null), google, 1000);
    expect(good).toEqual({ project_id: "hashbx-apps", expected: FCM_EXPECTED_PROJECT, match: true, checked_at: 1000 });
    resetFcmProjectState();
    const bad = await fcmProject(makeCtx({ ...env, FCM_SERVICE_ACCOUNT: await sa("other-proj") } as Env, null), google, 2000);
    expect(bad).toMatchObject({ project_id: "other-proj", expected: "hashbx-apps", match: false });
    resetFcmProjectState();
    expect(await fcmProject(makeCtx({ ...env, FCM_SERVICE_ACCOUNT: undefined } as Env, null), google)).toMatchObject({ project_id: null, match: false });
    expect(JSON.stringify([good, bad])).not.toMatch(SECRET_RE);
    expect(Object.keys(good).sort()).toEqual(["checked_at", "expected", "match", "project_id"]);
    expect(sends).toHaveLength(0);
  });

  it("cache project_id 5 นาที · secret เปลี่ยน = อ่านใหม่", async () => {
    const a = { ...env, FCM_SERVICE_ACCOUNT: await sa("hashbx-apps") } as Env;
    expect((await fcmProject(makeCtx(a, null), google, 0)).project_id).toBe("hashbx-apps");
    const b = { ...env, FCM_SERVICE_ACCOUNT: await sa("new-proj") } as Env;
    expect((await fcmProject(makeCtx(b, null), google, 1000)).project_id).toBe("new-proj");
  });

  it("ล็อกอินอยู่: validate_only ไป token ของตัวเองเท่านั้น → devices[{id_hash, status, error_code}] · ไม่มี token", async () => {
    const u = await mkUser();
    const other = await mkUser();
    const mine = tok("mine1");
    await registerFcm(ctxOf(u), { token: mine, app: "com.aaiixz.arena", ver: "1.0.51" });
    await registerFcm(ctxOf(other), { token: tok("other1"), app: "com.aaiixz.arena", ver: "1.0.51" });
    const E = { ...env, FCM_SERVICE_ACCOUNT: await sa("hashbx-apps") } as Env;
    const r = await fcmProject(makeCtx(E, u), google);
    expect(r.match).toBe(true);
    expect(r.devices).toEqual([{ id_hash: expect.stringMatching(/^[0-9a-f]{12}$/), status: "ok", error_code: null, apk_project: null, apk_match: false }]);
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toMatchObject({ validate_only: true, message: { token: mine } });
    expect(JSON.stringify(r)).not.toMatch(SECRET_RE);
    // ส่งไม่ผ่าน = รหัสอย่างเดียว (ไม่มีข้อความดิบ) · ไม่ลบ token
    reply = () => Response.json({ error: { code: 403, status: "PERMISSION_DENIED", message: "RAW-MSG", details: [{ errorCode: "SENDER_ID_MISMATCH" }] } }, { status: 403 });
    const r2 = await fcmProject(makeCtx(E, u), google);
    expect(r2.devices).toEqual([{ id_hash: r.devices![0].id_hash, status: "error", error_code: "SENDER_ID_MISMATCH", apk_project: null, apk_match: false }]);
    expect(JSON.stringify(r2)).not.toContain("RAW-MSG");
    const left = await env.DB.prepare("SELECT COUNT(*) n FROM fcm_tokens WHERE user_id = ?").bind(u).first<{ n: number }>();
    expect(left!.n).toBe(1);
    // ไม่มี secret = รหัส no_secret ต่อเครื่อง
    const r3 = await fcmProject(makeCtx({ ...env, FCM_SERVICE_ACCOUNT: undefined } as Env, u), google);
    expect(r3.devices).toEqual([{ id_hash: r.devices![0].id_hash, status: "error", error_code: "no_secret", apk_project: null, apk_match: false }]);
  });

  it("rate limit ≤ 6/นาที/IP", () => {
    for (let i = 0; i < 6; i++) expect(fcmProjectRateOk("1.2.3.4", 1000 + i)).toBe(true);
    expect(fcmProjectRateOk("1.2.3.4", 2000)).toBe(false);
    expect(fcmProjectRateOk("5.6.7.8", 2000)).toBe(true);
    expect(fcmProjectRateOk("1.2.3.4", 61_100)).toBe(true);
  });

  it("HTTP: 200 JSON · ครั้งที่ 7 จาก IP เดิม = 429 · CORS ให้ shell (credentials) · origin อื่นไม่มี ACAO · preflight GET เท่านั้น", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    const url = `${ORIGIN}/api/push/fcm-project`;
    const h = (ip: string, o = SHELL) => ({ headers: { Origin: o, Cookie: `__Host-eh_sid=${s.token}`, "CF-Connecting-IP": ip } });
    const r = await SELF.fetch(url, h("9.9.9.1"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SHELL);
    expect(r.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    const body = (await r.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ expected: "hashbx-apps", devices: [] });
    expect(JSON.stringify(body)).not.toMatch(SECRET_RE);
    const evil = await SELF.fetch(url, h("9.9.9.2", "https://evil.example"));
    expect(evil.headers.get("Access-Control-Allow-Origin")).toBeNull();
    for (let i = 0; i < 6; i++) expect((await SELF.fetch(url, h("9.9.9.3"))).status).toBe(200);
    const limited = await SELF.fetch(url, h("9.9.9.3"));
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { error: string }).error).toBe("rate_limited");
    const pre = await SELF.fetch(url, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "GET" } });
    expect(pre.status).toBe(204);
    expect((await SELF.fetch(url, { method: "OPTIONS", headers: { Origin: SHELL, "Access-Control-Request-Method": "POST" } })).status).toBe(403);
  });

  it("#fcm-check-in-ci: deploy-production เรียก endpoint หลัง smoke · HTTP≠200/match≠true = แดง · ไม่ใช้ secret · ไม่ continue-on-error · GitHub-hosted", () => {
    const i = deployWf.indexOf("- name: ตรวจโปรเจกต์ FCM (match hashbx-apps)");
    expect(i).toBeGreaterThan(deployWf.indexOf("- name: Smoke (ล็อกอินทดสอบปิด"));
    const step = deployWf.slice(i, deployWf.indexOf("- name:", i + 10));
    expect(step).toContain("https://arena.aaiixz.com/chat/api/push/fcm-project");
    expect(step).toContain('[ "$code" = 200 ] && [ "$m" = true ]');
    expect(step).toContain("exit 1");
    expect(step).toContain("project_id=$p");
    expect(step).not.toMatch(/secrets\.|continue-on-error|Authorization/);
    expect(deployWf).not.toMatch(/runs-on:.*self-hosted|kool-oracle/);
  });
});
