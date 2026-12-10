/** #remove-signup-cap: ไม่กั้นสมัครต่อ IP (เก็บสถิติอย่างเดียว) · Waitlist ปิดเมื่อ BETA_MODE=0 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { loginWithIdentity } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import { cleanupSignupIps } from "../src/server/safety/signup-cap";
import * as Safety from "../src/server/services/safety-admin";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const at = (e: typeof env, ip: string | null) => makeCtx(e, null, ip);

describe("ไม่มีเพดานสมัครต่อ IP (#remove-signup-cap · CGNAT)", () => {
  it("IP เดียวสมัคร 50 บัญชีผ่าน · เก็บสถิติ (hash ไม่ใช่ IP ดิบ) · บัญชีเดิมล็อกอินได้ · cron ลบเกิน 2 วัน", async () => {
    const ip = "198.51.100.77";
    const ids = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const id = i % 2
        ? await loginWithIdentity(at(env, ip), { provider: "google", providerAccountId: `g-nocap-${i}`, email: `nocap${i}@x.test`, emailVerified: true })
        : await loginWithIdentity(at(env, ip), { provider: "email", email: `nocap${i}@x.test`, emailVerified: true });
      ids.add(id);
    }
    expect(ids.size).toBe(50);
    expect(await loginWithIdentity(at(env, ip), { provider: "email", email: "nocap0@x.test", emailVerified: true })).toBeTypeOf("string");
    const raw = await env.DB.prepare("SELECT count(*) AS n FROM signup_ips WHERE ip_hash = ?").bind(ip).first<{ n: number }>();
    expect(raw?.n).toBe(0);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM signup_ips").first<{ n: number }>())?.n).toBeGreaterThanOrEqual(50);
    const cron = makeCtx(env, null);
    cron.now = () => Date.now() + 4 * 24 * 3600_000;
    await cleanupSignupIps(cron);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM signup_ips").first<{ n: number }>())?.n).toBe(0);
  });

  it("ผ่าน HTTP (ลิงก์อีเมล) หลังสมัครไปแล้ว 12 บัญชีจาก IP เดียว → ไม่มี error", async () => {
    const ip = "203.0.113.200";
    for (let i = 0; i < 12; i++) await loginWithIdentity(at(env, ip), { provider: "email", email: `def${i}@x.test`, emailVerified: true });
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "def-over@x.test" }) });
    const { devLink } = (await r.json()) as { devLink: string };
    const v = await SELF.fetch(devLink, { redirect: "manual", headers: { "CF-Connecting-IP": ip } });
    expect(v.status).toBe(302);
    expect(v.headers.get("Location")).not.toContain("error=");
  });
});

describe("Waitlist ตาม BETA_MODE", () => {
  it("BETA_MODE=0 → รับอีเมลรอคิวไม่ได้ (waitlist_closed) · BETA_MODE=1 → ได้", async () => {
    await expect(Safety.joinWaitlist(makeCtx({ ...env, BETA_MODE: "0" }, null), { email: "w0@x.test", consent: true })).rejects.toEqual(code("waitlist_closed"));
    await Safety.joinWaitlist(makeCtx({ ...env, BETA_MODE: "1" }, null), { email: "w1@x.test", consent: true });
    const r = await SELF.fetch(`${ORIGIN}/api/waitlist`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: "w2@x.test", consent: true }) });
    expect(r.status).toBe(404); // env ของ test ไม่ได้ตั้ง BETA_MODE
  });
});
