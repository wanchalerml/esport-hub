/** #admin-user-list-plus ②: IP เดียวสมัคร > 20 บัญชี/ชม. → push แอดมิน (แจ้งอย่างเดียว ไม่บล็อก) · 1 ครั้ง/IP/ชม. · ไม่มี IP เต็ม */
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { loginWithIdentity } from "../src/server/auth/session";
import { sha256 } from "../src/server/auth/crypto";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { b64u } from "../src/server/push/webpush";
import * as Push from "../src/server/services/push";
import { alertIfBurst, signupAlertLimit } from "../src/server/safety/signup-cap";
import { mkUser } from "./helpers";

let E: Env;
beforeAll(async () => {
  const k = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", k.privateKey)) as JsonWebKey;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", k.publicKey)) as ArrayBuffer);
  E = { ...env, VAPID_PUBLIC_KEY: b64u.enc(pub), VAPID_PRIVATE_KEY: jwk.d!, VAPID_SUBJECT: "mailto:test@example.com", SITE_URL: "https://arena.aaiixz.com" } as Env;
});

async function adminDevice() {
  const admin = await mkUser({ admin: true });
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
  await Push.subscribe(makeCtx(E, admin), { endpoint, keys: { p256dh: b64u.enc(new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer)), auth: b64u.enc(crypto.getRandomValues(new Uint8Array(16))) } });
  return endpoint;
}

describe("แจ้งเตือนสมัครถี่จาก IP เดียว", () => {
  it("ค่าเริ่มต้น 20 · ตั้งได้", () => {
    expect(signupAlertLimit({})).toBe(20);
    expect(signupAlertLimit({ SIGNUP_ALERT_PER_HOUR: "5" })).toBe(5);
    expect(signupAlertLimit({ SIGNUP_ALERT_PER_HOUR: "x" })).toBe(20);
  });

  it("21 บัญชี/ชม. → ส่ง 1 ครั้ง (บัญชีที่ 22+ ไม่ส่งซ้ำ) · ทุกบัญชีสมัครได้ · ชม.ถัดไปส่งได้อีก · IP อื่นไม่เกี่ยว", async () => {
    const endpoint = await adminDevice();
    const ip = "198.51.100.200";
    const hash = await sha256(`signup:${ip}`);
    const H = 3600_000;
    const T = Math.floor(Date.now() / H) * H + 10 * 60_000; // นาทีที่ 10 ของชั่วโมงนี้
    const at = (e: Env, t: number) => {
      const c = makeCtx(e, null, ip);
      c.now = () => t;
      return c;
    };
    for (let i = 0; i < 25; i++) await loginWithIdentity(at({ ...E, VAPID_PRIVATE_KEY: undefined } as Env, T), { provider: "email", email: `burst${i}@x.test`, emailVerified: true });
    expect((await env.DB.prepare("SELECT count(*) AS n FROM users WHERE email LIKE 'burst%@x.test'").first<{ n: number }>())?.n).toBe(25);
    // บัญชีที่ 21 จองแจ้งเตือนชั่วโมงนี้ไว้แล้ว (VAPID ปิดในรอบนั้น = ข้ามการส่ง ไม่กระทบการสมัคร)
    const row = await env.DB.prepare("SELECT count FROM signup_alerts WHERE ip_hash = ?").bind(hash).first<{ count: number }>();
    expect(row?.count).toBe(21);
    // ชั่วโมงถัดไป (ยังนับ 25 ใน 1 ชม. ที่ผ่านมา) → ส่งได้ 1 ครั้ง ถึงเครื่องแอดมิน
    const sent: { url: string; body: Uint8Array }[] = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), body: new Uint8Array(init!.body as ArrayBuffer) });
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    const next = T + 59 * 60_000; // นาทีที่ 9 ของชั่วโมงถัดไป · 25 แถวยังอยู่ใน 1 ชม.ล่าสุด
    const ctx = at(E, next);
    expect(await alertIfBurst(ctx, hash, next, f)).toBe(true);
    expect(await alertIfBurst(ctx, hash, next, f)).toBe(false);
    expect(sent.filter((s) => s.url === endpoint)).toHaveLength(1);
    // payload เข้ารหัส: ไม่มี IP ดิบในคำขอ
    expect(new TextDecoder().decode(sent[0].body)).not.toContain(ip);
    // IP อื่น 3 บัญชี = ไม่แจ้ง
    const other = await sha256("signup:198.51.100.201");
    expect(await alertIfBurst(makeCtx(E, null, "198.51.100.201"), other, Date.now(), f)).toBe(false);
  });

  it("ข้อความแจ้งเตือน: hash 8 ตัว + จำนวน + ลิงก์กรองตาม hash (ไม่มี IP)", async () => {
    const { u } = await import("../src/i18n/locales/th");
    const body = u.adminUsers.alertBody.replace("{ip}", "AbCd1234").replace("{n}", "21");
    expect(body).toContain("AbCd1234");
    expect(body).toContain("21");
    expect(Push.parseAlert({ kind: "alert", title: u.adminUsers.alertTitle, body, url: "/admin/users?ip=AbCd1234", tag: "signup-burst:AbCd1234" }).url).toBe("/admin/users?ip=AbCd1234");
  });
});
