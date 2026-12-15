/** #reviewer-login: ผู้ตรวจ Google Play ล็อกอินอีเมล+รหัสผ่าน · ปิดเป็นค่าเริ่ม · allowlist · rate limit · ล็อก · เตือน */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import {
  hashPassword,
  parseHash,
  REVIEWER_FAIL_MAX,
  REVIEWER_FRIEND,
  REVIEWER_LOCK_FAILS,
  REVIEWER_SERVER_NAME,
  reviewerLogin,
  reviewerLoginEnabled,
  verifyPassword,
} from "../src/server/auth/reviewer-login";
import { hashPassword as nodeHash, randomPassword } from "../scripts/reviewer-password.mjs";
import docs from "../docs/reviewer-login.md?raw";
import gitignore from "../.gitignore?raw";

const PW = "correct-horse-battery-9";
const EMAIL = "play-review@example.com";
let HASH = "";
const noFetch = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
const on = (extra: Partial<Env> = {}): Env => ({ ...(env as unknown as Env), REVIEWER_LOGIN: "on", REVIEWER_EMAILS: `${EMAIL}, other@example.com`, REVIEWER_PASSWORD_HASH: HASH, ...extra });
let ipN = 0;
const ctxFor = (e: Env, ip = `198.51.100.${++ipN}`) => makeCtx(e, null, ip);
const code = async (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number; code?: string; message?: string }) => (e.status ? `${e.status} ${e.code}` : `ERR ${e.message}`));

beforeAll(async () => {
  HASH = await hashPassword(PW, new Uint8Array(16).fill(7), 20_000);
});

describe("#reviewer-login สวิตช์ + hash", () => {
  it("ปิดเป็นค่าเริ่ม · ต้องครบ on + allowlist + hash", () => {
    expect(reviewerLoginEnabled(env as unknown as Env)).toBe(false);
    expect(reviewerLoginEnabled(on())).toBe(true);
    expect(reviewerLoginEnabled(on({ REVIEWER_LOGIN: "1" }))).toBe(false);
    expect(reviewerLoginEnabled(on({ REVIEWER_LOGIN: "off" }))).toBe(false);
    expect(reviewerLoginEnabled(on({ REVIEWER_EMAILS: "" }))).toBe(false);
    expect(reviewerLoginEnabled(on({ REVIEWER_EMAILS: "not-an-email" }))).toBe(false);
    expect(reviewerLoginEnabled(on({ REVIEWER_PASSWORD_HASH: "plaintext-password" }))).toBe(false);
  });

  it("hash ของสคริปต์ Node ตรงกับ Worker · รหัสผิด = false · hash รูปผิด/รอบเกินเพดาน = ไม่รับ", async () => {
    const h = nodeHash(PW, Buffer.alloc(16, 3), 20_000);
    expect(await verifyPassword(PW, h)).toBe(true);
    expect(await verifyPassword(PW + "x", h)).toBe(false);
    expect(await verifyPassword("", h)).toBe(false);
    expect(parseHash(h.replace("$20000$", "$999999$"))).toBeNull();
    expect(parseHash("sha256$abc")).toBeNull();
    expect(randomPassword()).toMatch(/^[A-HJ-NP-Za-km-z2-9]{20}$/);
  });

  it("HTTP: ปิดสวิตช์ = GET/POST 404 · หน้าไม่บอกว่ามี", async () => {
    expect((await SELF.fetch("https://example.com/api/auth/reviewer-login")).status).toBe(404);
    const r = await SELF.fetch("https://example.com/api/auth/reviewer-login", { method: "POST", headers: { Origin: "https://example.com", "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PW }) });
    expect(r.status).toBe(404);
  });
});

describe("#reviewer-login ปฏิเสธ", () => {
  it("ปิดสวิตช์ (off) = 404 แม้รหัสถูก", async () => {
    expect(await code(reviewerLogin(ctxFor(on({ REVIEWER_LOGIN: "off" })), { email: EMAIL, password: PW }, noFetch))).toBe("404 not_found");
  });

  it("รหัสผิด = 403 + audit (IP เป็น hash) + client_errors + เตือน error-alert ตั้งแต่ครั้งแรก", async () => {
    const calls: string[] = [];
    const f = (async (u: string) => (calls.push(String(u)), new Response('{"number":1}', { status: 201 }))) as unknown as typeof fetch;
    const e = on({ GITHUB_ALERT_TOKEN: "x", GITHUB_ALERT_REPO: "o/r" } as Partial<Env>);
    const ip = "203.0.113.9";
    expect(await code(reviewerLogin(ctxFor(e, ip), { email: EMAIL, password: "wrong-password" }, f))).toBe("403 reviewer_login_denied");
    const a = await env.DB.prepare("SELECT detail FROM admin_audit WHERE action = 'reviewer_login_fail' ORDER BY created_at DESC LIMIT 1").first<{ detail: string }>();
    expect(a!.detail).not.toContain(ip);
    expect(JSON.parse(a!.detail)).toMatchObject({ email: EMAIL, code: "bad_password" });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM client_errors WHERE area = 'reviewer_login' AND code = 'bad_password'").first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM client_error_alerts WHERE area = 'reviewer_login' AND code = 'bad_password'").first()).toMatchObject({ n: 1 });
  });

  it("อีเมลนอก allowlist = 403 เหมือนรหัสผิด (ไม่บอกว่าอีเมลไหนใช้ได้) · ไม่สร้างบัญชี · ไม่บันทึกอีเมลที่พิมพ์มา", async () => {
    expect(await code(reviewerLogin(ctxFor(on()), { email: "attacker@example.com", password: PW }, noFetch))).toBe("403 reviewer_login_denied");
    expect(await env.DB.prepare("SELECT 1 FROM users WHERE email = 'attacker@example.com'").first()).toBeNull();
    const a = await env.DB.prepare("SELECT detail FROM admin_audit WHERE action = 'reviewer_login_fail' ORDER BY created_at DESC LIMIT 1").first<{ detail: string }>();
    expect(JSON.parse(a!.detail)).toMatchObject({ email: null, code: "not_allowed" });
  });

  it("super admin ใน allowlist = ไม่รับ", async () => {
    expect(await code(reviewerLogin(ctxFor(on({ SUPER_ADMIN_EMAILS: EMAIL })), { email: EMAIL, password: PW }, noFetch))).toBe("403 reviewer_login_denied");
  });

  it(`rate limit: ผิด ${REVIEWER_FAIL_MAX} ครั้ง/15 นาที/IP → 429 (รหัสถูกก็ 429) · IP อื่นยังลองได้`, async () => {
    const e = on();
    const ip = "192.0.2.50";
    for (let i = 0; i < REVIEWER_FAIL_MAX; i++) expect(await code(reviewerLogin(ctxFor(e, ip), { email: "x@example.com", password: "nope" }, noFetch))).toBe("403 reviewer_login_denied");
    expect(await code(reviewerLogin(ctxFor(e, ip), { email: EMAIL, password: PW }, noFetch))).toBe("429 rate_limited");
    expect(await code(reviewerLogin(ctxFor(e, "192.0.2.51"), { email: "x@example.com", password: "nope" }, noFetch))).toBe("403 reviewer_login_denied");
  });

  it(`ล็อก: ผิดรวม ${REVIEWER_LOCK_FAILS} ครั้ง/ชม. ต่ออีเมลผู้ตรวจ (หลาย IP) → รหัสถูกก็ไม่รับ`, async () => {
    const e = on({ REVIEWER_EMAILS: "locked@example.com" });
    for (let i = 0; i < REVIEWER_LOCK_FAILS; i++) await code(reviewerLogin(ctxFor(e), { email: "locked@example.com", password: "nope" }, noFetch));
    expect(await code(reviewerLogin(ctxFor(e), { email: "locked@example.com", password: PW }, noFetch))).toBe("429 reviewer_locked");
    expect(await env.DB.prepare("SELECT count(*) AS n FROM client_errors WHERE area = 'reviewer_login' AND code = 'locked'").first()).toMatchObject({ n: 1 });
  });
});

describe("#reviewer-login สำเร็จ", () => {
  it("ได้บัญชีผู้ใหญ่ onboard แล้ว · ไม่ใช่แอดมิน · มีเพื่อนทดสอบ + เซิร์ฟเวอร์ตัวอย่าง · ทำซ้ำได้", async () => {
    const e = on();
    const uid = await reviewerLogin(ctxFor(e), { email: EMAIL.toUpperCase(), password: PW }, noFetch);
    await env.DB.prepare("INSERT INTO app_admins (user_id, created_at) VALUES (?, 0) ON CONFLICT DO NOTHING").bind(uid).run();
    expect(await reviewerLogin(ctxFor(e), { email: EMAIL, password: PW }, noFetch)).toBe(uid);
    expect(await env.DB.prepare("SELECT 1 FROM app_admins WHERE user_id = ?").bind(uid).first()).toBeNull();
    const p = await env.DB.prepare("SELECT age_group, onboarded_at, birth_date FROM profiles WHERE id = ?").bind(uid).first<{ age_group: string; onboarded_at: number | null; birth_date: string }>();
    expect(p).toMatchObject({ age_group: "adult", birth_date: "1990-01-01" });
    expect(p!.onboarded_at).toBeTruthy();
    const friend = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(REVIEWER_FRIEND.email).first<{ id: string }>();
    const [x, y] = uid < friend!.id ? [uid, friend!.id] : [friend!.id, uid];
    expect(await env.DB.prepare("SELECT 1 AS f FROM friendships WHERE user_a = ? AND user_b = ?").bind(x, y).first()).toEqual({ f: 1 });
    const servers = await env.DB.prepare("SELECT id FROM servers WHERE owner_id = ? AND name = ?").bind(uid, REVIEWER_SERVER_NAME).all<{ id: string }>();
    expect(servers.results).toHaveLength(1);
    expect(await env.DB.prepare("SELECT role FROM members WHERE server_id = ? AND user_id = ?").bind(servers.results[0].id, friend!.id).first()).toEqual({ role: "member" });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'reviewer_login' AND actor_id = ?").bind(uid).first()).toMatchObject({ n: 2 });
  });

  it("ผู้ตรวจ 2 อีเมล = เป็นเพื่อนกัน + อยู่เซิร์ฟเวอร์ตัวอย่าง (2 เครื่องโทรหากันได้)", async () => {
    const e = on({ REVIEWER_EMAILS: "rev-a@example.com,rev-b@example.com" });
    const a = await reviewerLogin(ctxFor(e), { email: "rev-a@example.com", password: PW }, noFetch);
    const b = await reviewerLogin(ctxFor(e), { email: "rev-b@example.com", password: PW }, noFetch);
    const [x, y] = a < b ? [a, b] : [b, a];
    expect(await env.DB.prepare("SELECT 1 AS f FROM friendships WHERE user_a = ? AND user_b = ?").bind(x, y).first()).toEqual({ f: 1 });
    const sb = await env.DB.prepare("SELECT id FROM servers WHERE owner_id = ? AND name = ?").bind(b, REVIEWER_SERVER_NAME).first<{ id: string }>();
    expect(await env.DB.prepare("SELECT role FROM members WHERE server_id = ? AND user_id = ?").bind(sb!.id, a).first()).toEqual({ role: "member" });
  });

  it("เพื่อนทดสอบล็อกอินเองไม่ได้ (ไม่อยู่ใน allowlist)", async () => {
    expect(await code(reviewerLogin(ctxFor(on()), { email: REVIEWER_FRIEND.email, password: PW }, noFetch))).toBe("403 reviewer_login_denied");
  });
});

describe("#reviewer-login docs", () => {
  it("ขั้นตอน Kelvin + Play Console + ปิดหลังผ่าน · ไฟล์รหัสอยู่ใน .gitignore", () => {
    for (const s of ["REVIEWER_LOGIN", "REVIEWER_EMAILS", "REVIEWER_PASSWORD_HASH", "/chat/login/review", "App access", "reviewer-password.mjs", "off"]) expect(docs).toContain(s);
    expect(gitignore).toContain("reviewer-password.txt");
  });
});
