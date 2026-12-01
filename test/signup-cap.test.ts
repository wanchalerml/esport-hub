/** #esport-signup-cap: เพดานสร้างบัญชีใหม่ต่อ IP/วัน (OAuth + ลิงก์อีเมล) · Waitlist ปิดเมื่อ BETA_MODE=0 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { loginWithIdentity } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { cleanupSignupIps } from "../src/server/safety/signup-cap";
import * as Safety from "../src/server/services/safety-admin";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const at = (e: Env, ip: string | null) => makeCtx(e, null, ip);

describe("เพดานสมัครต่อ IP ต่อวัน", () => {
  it("บัญชีใหม่เกินเพดาน = signup_ip_limit · บัญชีเดิมล็อกอินได้เสมอ · IP อื่นไม่กระทบ · ครบ 24 ชม. สมัครได้อีก", async () => {
    const e: Env = { ...env, SIGNUP_PER_IP_DAY: "3" };
    const ip = "198.51.100.77";
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await loginWithIdentity(at(e, ip), { provider: "google", providerAccountId: `g-cap-${i}`, email: `cap${i}@x.test`, emailVerified: true }));
    await expect(loginWithIdentity(at(e, ip), { provider: "email", email: "cap-over@x.test", emailVerified: true })).rejects.toEqual(code("signup_ip_limit"));
    await expect(loginWithIdentity(at(e, ip), { provider: "google", providerAccountId: "g-cap-new", email: null, emailVerified: false })).rejects.toEqual(code("signup_ip_limit"));
    // บัญชีเดิม (provider เดิม / อีเมลเดิม) ไม่ถูกกั้น
    expect(await loginWithIdentity(at(e, ip), { provider: "google", providerAccountId: "g-cap-0", email: "cap0@x.test", emailVerified: true })).toBe(ids[0]);
    expect(await loginWithIdentity(at(e, ip), { provider: "email", email: "cap1@x.test", emailVerified: true })).toBe(ids[1]);
    // IP อื่น
    await loginWithIdentity(at(e, "198.51.100.78"), { provider: "email", email: "cap-other@x.test", emailVerified: true });
    // ไม่เก็บ IP ดิบ
    const raw = await env.DB.prepare("SELECT count(*) AS n FROM signup_ips WHERE ip_hash = ?").bind(ip).first<{ n: number }>();
    expect(raw?.n).toBe(0);
    // ผ่านไป 25 ชม. → สมัครได้ · cron ลบแถวเกิน 2 วัน
    const later = at(e, ip);
    later.now = () => Date.now() + 25 * 3600_000;
    await loginWithIdentity(later, { provider: "email", email: "cap-next-day@x.test", emailVerified: true });
    const cron = makeCtx(e, null);
    cron.now = () => Date.now() + 4 * 24 * 3600_000;
    await cleanupSignupIps(cron);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM signup_ips").first<{ n: number }>())?.n).toBe(0);
  });

  it("ค่าเริ่มต้น 10/วัน · ผ่าน HTTP (ลิงก์อีเมล) เกินเพดาน → กลับหน้า login พร้อม error=signup_ip_limit", async () => {
    const ip = "203.0.113.200";
    for (let i = 0; i < 10; i++) await loginWithIdentity(at(env, ip), { provider: "email", email: `def${i}@x.test`, emailVerified: true });
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "def-over@x.test" }) });
    const { devLink } = (await r.json()) as { devLink: string };
    const v = await SELF.fetch(devLink, { redirect: "manual", headers: { "CF-Connecting-IP": ip } });
    expect(v.status).toBe(302);
    expect(v.headers.get("Location")).toContain("/login?error=signup_ip_limit");
    // อีกเครือข่ายสมัครได้
    const r2 = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "def-ok@x.test" }) });
    const v2 = await SELF.fetch(((await r2.json()) as { devLink: string }).devLink, { redirect: "manual", headers: { "CF-Connecting-IP": "203.0.113.201" } });
    expect(v2.headers.get("Location")).not.toContain("error=");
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
