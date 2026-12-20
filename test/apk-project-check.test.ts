/** #apk-project-check (แผน v41 · ac5 Kelvin 20 ธ.ค.): APK ส่ง project (FirebaseApp options.projectId) → เก็บต่อ token · fcm-project คืน apk_project/apk_match · admin เห็นคอลัมน์ */
import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { resetFcmCache } from "../src/server/push/fcm";
import { fcmDevicesForAdmin } from "../src/server/services/fcm-devices";
import { fcmProject, resetFcmProjectState } from "../src/server/services/fcm-health";
import { parseFcmExtra } from "../src/server/services/push";
import { ctxOf, mkUser } from "./helpers";
import migration from "../migrations/0053_fcm_apk_project.sql?raw";

const ORIGIN = "https://example.com";
const APP = { app: "com.aaiixz.arena", ver: "1.0.52" };
const tok = (s: string) => `apk-proj-${s}-`.padEnd(48, "x");
const col = (t: string) => env.DB.prepare("SELECT apk_project p FROM fcm_tokens WHERE token = ?").bind(t).first<{ p: string | null }>().then((r) => r?.p);
async function post(uid: string, body: unknown) {
  const s = await createSession(ctxOf(uid), uid);
  return SELF.fetch(`${ORIGIN}/api/push/fcm`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${s.token}`, Origin: ORIGIN, "Content-Type": "application/json", "x-csrf-token": s.csrf }, body: JSON.stringify(body) });
}
let PEM = "";
async function sa(project: string) {
  if (!PEM) {
    const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
    let bin = "";
    for (const x of der) bin += String.fromCharCode(x);
    PEM = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  }
  return JSON.stringify({ type: "service_account", project_id: project, client_email: `f@${project}.iam.gserviceaccount.com`, private_key: PEM });
}
const google = (async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "ya29.a", expires_in: 3600 });
  if (url.startsWith("https://fcm.googleapis.com/v1/")) return Response.json({ name: "x" });
  return new Response("unexpected", { status: 500 });
}) as typeof fetch;

beforeEach(() => {
  resetFcmProjectState();
  resetFcmCache();
});

describe("#apk-project-check: migration 0053", () => {
  it("ADD COLUMN อย่างเดียว (nullable) · ไม่มี DROP/UPDATE/DELETE/INSERT · CHECK a-z0-9- ≤ 64", async () => {
    const sql = migration.replace(/^--.*$/gm, "");
    const stmts = sql.split(";").map((x) => x.trim()).filter(Boolean);
    expect(stmts).toHaveLength(1);
    expect(stmts[0]).toMatch(/^ALTER TABLE fcm_tokens ADD COLUMN apk_project TEXT CHECK/);
    expect(sql).not.toMatch(/\b(DROP|UPDATE|DELETE|INSERT|RENAME|NOT NULL)\b/i);
    const u = await mkUser();
    await env.DB.prepare("INSERT INTO fcm_tokens (id, user_id, token, app, created_at, updated_at) VALUES (?, ?, ?, 'com.aaiixz.arena', 0, 0)").bind(crypto.randomUUID(), u, tok("raw")).run();
    await expect(env.DB.prepare("UPDATE fcm_tokens SET apk_project = 'Bad_Proj' WHERE token = ?").bind(tok("raw")).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE fcm_tokens SET apk_project = ? WHERE token = ?").bind("a".repeat(65), tok("raw")).run()).rejects.toThrow();
  });
});

describe("#apk-project-check: POST /api/push/fcm {project}", () => {
  it("project ถูกรูป = เก็บต่อ token · ไม่มี/ผิดรูป = null และลงทะเบียนสำเร็จ (แอปเก่าไม่พัง) · ส่งซ้ำแบบไม่มี project ไม่ล้างค่าเดิม", async () => {
    const u = await mkUser();
    expect((await post(u, { token: tok("old"), ...APP })).status).toBe(200);
    expect(await col(tok("old"))).toBeNull();
    expect((await post(u, { token: tok("new"), ...APP, project: "hashbx-apps" })).status).toBe(200);
    expect(await col(tok("new"))).toBe("hashbx-apps");
    expect((await post(u, { token: tok("new"), ...APP })).status).toBe(200);
    expect(await col(tok("new"))).toBe("hashbx-apps");
    for (const bad of ["Hashbx-Apps", "has bx", "a".repeat(65), "", 123, null, { x: 1 }, "proj_1"]) {
      const t = tok(`bad${Math.random().toString(36).slice(2, 8)}`);
      expect((await post(u, { token: t, ...APP, project: bad })).status).toBe(200);
      expect(await col(t)).toBeNull();
    }
    expect(parseFcmExtra({ project: "a".repeat(64) }).project).toBe("a".repeat(64));
  });
});

describe("#apk-project-check: GET fcm-project + admin", () => {
  it("devices[] มี apk_project + apk_match (เทียบ project_id ของเซิร์ฟเวอร์) · null = แอปรุ่นเก่า (apk_match false)", async () => {
    const u = await mkUser();
    await post(u, { token: tok("m1"), ...APP, project: "hashbx-apps" });
    await post(u, { token: tok("m2"), ...APP, project: "other-proj" });
    await post(u, { token: tok("m3"), ...APP });
    const r = await fcmProject(makeCtx({ ...env, FCM_SERVICE_ACCOUNT: await sa("hashbx-apps") } as Env, u), google);
    const got = Object.fromEntries(r.devices!.map((d) => [String(d.apk_project), d.apk_match]));
    expect(got).toEqual({ "hashbx-apps": true, "other-proj": false, null: false });
    expect(JSON.stringify(r)).not.toMatch(/apk-proj-|private_key|client_email/);
  });

  it("หน้า admin (super เท่านั้น) ได้ apkProject ต่อเครื่อง", async () => {
    const u = await mkUser();
    await post(u, { token: tok("adm"), ...APP, project: "hashbx-apps" });
    const sup = await mkUser({ admin: true });
    await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(sup).run();
    const res = await fcmDevicesForAdmin(ctxOf(sup), u);
    expect(res!.devices.map((d) => d.apkProject)).toEqual(["hashbx-apps"]);
  });
});
