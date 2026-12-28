/**
 * #apk-call-no-ring-hold155: ล็อกพฤติกรรมคำขอลงทะเบียน token FCM จากแอป APK จริง
 * (arena-superapp ChatApi.java send(): HttpURLConnection · Origin = https://app.aaiixz.com · Content-Type application/json · cookie จาก CookieManager
 *  · ไม่มี Sec-Fetch-Site · ไม่มี x-csrf-token) → ต้อง 200 + มีแถวใน fcm_tokens · ไม่มี session = 401
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { ctxOf, mkUser } from "./helpers";

const SHELL = "https://app.aaiixz.com";
const PROD = { ...env, SITE_URL: "https://arena.aaiixz.com" } as unknown as Env; // production: SITE_URL = arena · shell = app.aaiixz.com
const tok = (s: string) => `apk-fcm-${s}-`.padEnd(40, "x");
const n = (t: string) => env.DB.prepare("SELECT count(*) AS n FROM fcm_tokens WHERE token = ?").bind(t).first<{ n: number }>().then((r) => r!.n);
const body = (t: string) => JSON.stringify({ token: t, app: "com.aaiixz.arena", ver: "1.4.0" });

async function appHeaders(uid: string | null): Promise<Record<string, string>> {
  const h: Record<string, string> = { Origin: SHELL, "Content-Type": "application/json" }; // ไม่มี Sec-Fetch-Site / x-csrf-token (เหมือนแอป)
  if (uid) h.Cookie = `__Host-eh_sid=${(await createSession(ctxOf(uid), uid)).token}`;
  return h;
}

describe("#apk-fcm-register: คำขอจากแอปจริง", () => {
  it("handleApi (prod-like: SITE_URL=arena, URL app.aaiixz.com/api/push/fcm) → 200 + แถวใน fcm_tokens", async () => {
    const u = await mkUser();
    const t = tok("direct");
    const r = (await handleApi(new Request(`${SHELL}/api/push/fcm`, { method: "POST", headers: await appHeaders(u), body: body(t) }), PROD))!;
    expect(r.status).toBe(200);
    expect(await n(t)).toBe(1);
  });

  it("ทางเต็ม worker: POST https://app.aaiixz.com/chat/api/push/fcm (path /chat ถูกตัดเป็น /api/push/fcm) → 200 + แถว · ผูกกับ user ของ cookie", async () => {
    const u = await mkUser();
    const t = tok("worker");
    const r = await SELF.fetch(`${SHELL}/chat/api/push/fcm`, { method: "POST", headers: await appHeaders(u), body: body(t) });
    expect(r.status).toBe(200);
    expect(await env.DB.prepare("SELECT user_id FROM fcm_tokens WHERE token = ?").bind(t).first()).toEqual({ user_id: u });
  });

  it("ยังไม่มี session ของแชท (ลงทะเบียนก่อนล็อกอินแชทเสร็จ / cookie ว่าง) = 401 · ไม่มีแถว", async () => {
    const t = tok("nosess");
    const r = await SELF.fetch(`${SHELL}/chat/api/push/fcm`, { method: "POST", headers: await appHeaders(null), body: body(t) });
    expect(r.status).toBe(401);
    expect(await n(t)).toBe(0);
    const bad = await SELF.fetch(`${SHELL}/chat/api/push/fcm`, { method: "POST", headers: { ...(await appHeaders(null)), Cookie: "__Host-eh_sid=not-a-real-session" }, body: body(tok("badsess")) });
    expect(bad.status).toBe(401);
  });

  it("ข้อกำหนดที่ทำให้ผ่าน: ต้องเป็น application/json และ Origin ของ shell · ขาดข้อใด = 403 (ไม่ใช่ทางลัด shell → ตกไปเช็ก csrf)", async () => {
    const u = await mkUser();
    const base = await appHeaders(u);
    const t1 = await SELF.fetch(`${SHELL}/chat/api/push/fcm`, { method: "POST", headers: { ...base, "Content-Type": "text/plain" }, body: body(tok("ct")) });
    expect(t1.status).toBe(403);
    const t2 = await SELF.fetch(`${SHELL}/chat/api/push/fcm`, { method: "POST", headers: { ...base, Origin: "https://evil.example" }, body: body(tok("org")) });
    expect(t2.status).toBe(403);
  });
});
