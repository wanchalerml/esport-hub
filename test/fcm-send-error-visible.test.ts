/** #fcm-send-error-visible: ส่ง FCM ไม่สำเร็จต้องเห็นเป็นรหัส (ไม่กลืนเงียบ) · ไม่มี token/ข้อความดิบจาก Google ในผล/ล็อก · พฤติกรรมลบ token ที่ตายแล้วเหมือนเดิม */
import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { resetFcmCache } from "../src/server/push/fcm";
import * as Push from "../src/server/services/push";
import * as TestCall from "../src/server/services/test-call";
import { ctxOf, mkUser } from "./helpers";

const APP = { app: "com.aaiixz.arena", ver: "1.0.50" };
const tok = (tag: string) => `${tag}:APA91b${"y".repeat(140)}`;
const RAW = "RAW-GOOGLE-TEXT-should-never-leak";
let SA: string;
let reply: (token: string) => Response | null;
let hasAccess = true;

async function serviceAccount() {
  const k = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", k.privateKey)) as ArrayBuffer);
  let bin = "";
  for (const x of der) bin += String.fromCharCode(x);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({ type: "service_account", project_id: "arena-test", client_email: "fcm@arena-test.iam.gserviceaccount.com", private_key: pem });
}
const err = (status: number, st: string, errorCode?: string) =>
  Response.json({ error: { code: status, status: st, message: RAW, ...(errorCode ? { details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }] } : {}) } }, { status });
const rows = (uid: string) => env.DB.prepare("SELECT token FROM fcm_tokens WHERE user_id = ?").bind(uid).all().then((r) => r.results);

let logs: string[] = [];
beforeEach(async () => {
  SA ??= await serviceAccount();
  reply = () => null;
  hasAccess = true;
  logs = [];
  resetFcmCache();
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a.map(String).join(" ")));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://oauth2.googleapis.com/")) {
      return hasAccess ? Response.json({ access_token: "ya29.t", expires_in: 3600 }) : new Response("no", { status: 401 });
    }
    if (url.startsWith("https://fcm.googleapis.com/v1/")) {
      const t = JSON.parse(String(init!.body)).message.token as string;
      return reply(t) ?? Response.json({ name: "ok" });
    }
    return new Response("unexpected", { status: 500 });
  });
});
afterEach(() => vi.restoreAllMocks());

async function run(token: string) {
  const u = await mkUser();
  await Push.registerFcm(ctxOf(u), { token, ...APP });
  const stats: Push.PushStats = { web: 0, fcm: 0, ok: 0 };
  const E = { ...env, FCM_SERVICE_ACCOUNT: SA } as Env;
  await Push.deliver(E, { users: [u], title: "t", body: "b", url: "/x", kind: "call", call: { room: "r", id: "c1" }, stats });
  return { u, stats };
}

describe("#fcm-send-error-visible", () => {
  it("403 SENDER_ID_MISMATCH / PERMISSION_DENIED → รหัสใน stats.errors · token เก็บไว้", async () => {
    const t1 = tok("a1");
    reply = () => err(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH");
    const r1 = await run(t1);
    expect(r1.stats).toMatchObject({ fcm: 1, ok: 0, errors: { SENDER_ID_MISMATCH: 1 } });
    expect(await rows(r1.u)).toHaveLength(1);
    const t2 = tok("a2");
    reply = () => err(403, "PERMISSION_DENIED");
    const r2 = await run(t2);
    expect(r2.stats.errors).toEqual({ PERMISSION_DENIED: 1 });
  });

  it("400 INVALID_ARGUMENT (payload) = เก็บ token · รหัสถูกนับ", async () => {
    reply = () => err(400, "INVALID_ARGUMENT");
    const r = await run(tok("b1"));
    expect(r.stats.errors).toEqual({ INVALID_ARGUMENT: 1 });
    expect(await rows(r.u)).toHaveLength(1);
  });

  it("404 UNREGISTERED = ลบ token เหมือนเดิม และนับรหัส", async () => {
    reply = () => err(404, "NOT_FOUND", "UNREGISTERED");
    const r = await run(tok("c1"));
    expect(r.stats.errors).toEqual({ UNREGISTERED: 1 });
    expect(await rows(r.u)).toHaveLength(0);
  });

  it("ขอ access token ไม่ได้ → no_access_token (ไม่กลืนเงียบ)", async () => {
    hasAccess = false;
    const r = await run(tok("d1"));
    expect(r.stats).toMatchObject({ fcm: 1, ok: 0, errors: { no_access_token: 1 } });
    expect(await rows(r.u)).toHaveLength(1);
  });

  it("ส่งสำเร็จ = ไม่มี errors · ok นับ", async () => {
    const r = await run(tok("e1"));
    expect(r.stats).toMatchObject({ fcm: 1, ok: 1 });
    expect(r.stats.errors ?? {}).toEqual({});
  });

  it("ผล/ล็อกไม่มี token และไม่มีข้อความดิบจาก Google · รหัสแปลกถูกแทนด้วย HTTP_<status>", async () => {
    const t = tok("f1");
    reply = () => err(403, "PERMISSION_DENIED", "weird code <script>");
    const r = await run(t);
    const all = JSON.stringify(r.stats) + logs.join("\n");
    expect(all).not.toContain(t);
    expect(all).not.toContain(RAW);
    expect(r.stats.errors).toEqual({ HTTP_403: 1 });
  });

  it("สายทดสอบ: testCallStatus คืน fcmErrors หลัง alarm", async () => {
    const u = await mkUser();
    const t = tok("g1");
    await Push.registerFcm(ctxOf(u), { token: t, ...APP });
    const E = { ...env, FCM_SERVICE_ACCOUNT: SA } as Env;
    const hub = env.USER_HUB.get(env.USER_HUB.idFromName(u));
    await runInDurableObject(hub, (inst) => {
      (inst as unknown as { env: Env }).env = { ...(inst as unknown as { env: Env }).env, FCM_SERVICE_ACCOUNT: SA };
    });
    reply = () => err(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH");
    const s = await TestCall.startTestCall(makeCtx(E, u));
    expect(s.fcmErrors).toEqual({});
    await runInDurableObject(hub, (_i, state) => state.storage.sql.exec("UPDATE test_calls SET ring_at = ? WHERE id = ?", Date.now() - 1, s.id));
    await runDurableObjectAlarm(hub);
    const st = await TestCall.testCallStatus(makeCtx(E, u), s.id);
    expect(st).toMatchObject({ state: "ringing", fcm: 1, sent: 0, fcmErrors: { SENDER_ID_MISMATCH: 1 } });
    expect(JSON.stringify(st)).not.toContain(t);
    await runInDurableObject(hub, (_i, state) => state.storage.deleteAlarm());
  });
});
