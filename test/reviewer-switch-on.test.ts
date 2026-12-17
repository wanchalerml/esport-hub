/** #reviewer-switch-on-prep: เปิดสวิตช์ shell แล้วแต่ยังไม่มีรหัส = ล็อกอินไม่ได้ · config production ถูกต้อง */
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import wrangler from "../wrangler.jsonc?raw";
import docs from "../docs/reviewer-login.md?raw";
import type { Env } from "../src/server/env";
import { REVIEWER_SETTING_KEY, hashPassword } from "../src/server/auth/reviewer-login";
import { handleApi } from "../src/server/router";

const ORIGIN = "https://example.com";
const E = { ...(env as unknown as Env), REVIEWER_SHELL_SSO: "on", SSO_SHARED_KEY: "k".repeat(40), SHELL_ORIGIN: "https://app.aaiixz.com" } as Env;
const post = (password: string) =>
  handleApi(new Request(`${ORIGIN}/api/auth/reviewer-login`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: "play-review@aaiixz.com", password }) }), E);
const get = () => handleApi(new Request(`${ORIGIN}/api/auth/reviewer-login`), E);

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM support_settings WHERE key = ?").bind(REVIEWER_SETTING_KEY).run();
});

describe("#reviewer-switch-on-prep: REVIEWER_SHELL_SSO=on ไม่เปิดช่องโหว่", () => {
  it("ยังไม่สุ่มรหัส: GET/POST = 404 · ไม่มี cookie · ไม่มี code · ไม่สร้างบัญชี (รหัสอะไรก็ไม่ผ่าน)", async () => {
    expect((await get())!.status).toBe(404);
    for (const pw of ["", "password", "play-review@aaiixz.com", "x".repeat(24)]) {
      const r = (await post(pw))!;
      expect(r.status, pw).toBe(404);
      expect(r.headers.getSetCookie()).toEqual([]);
      expect(await r.text()).not.toMatch(/_shell|v1r|code/);
    }
    expect(await env.DB.prepare("SELECT 1 FROM users WHERE email = 'play-review@aaiixz.com'").first()).toBeNull();
  });

  it("สุ่มรหัสแล้วแต่รหัสผิด = 403 ไม่มี code/cookie · รหัสถูก = ออก code ไป shell", async () => {
    const pw = "switch-on-test-password-24";
    await env.DB.prepare("INSERT INTO support_settings (key, value, updated_at) VALUES (?, ?, 0)").bind(REVIEWER_SETTING_KEY, await hashPassword(pw, new Uint8Array(16).fill(9), 20_000)).run();
    const bad = (await post("wrong-password"))!;
    expect(bad.status).toBe(403);
    expect(bad.headers.getSetCookie()).toEqual([]);
    expect(await bad.text()).not.toMatch(/_shell|v1r/);
    const ok = (await post(pw))!;
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { next: string }).next).toMatch(/^https:\/\/app\.aaiixz\.com\/_shell\/sso\/reviewer\?code=v1r\./);
  });

  it("REVIEWER_LOGIN=off ชนะ: ปิดทั้งที่มีรหัสและ REVIEWER_SHELL_SSO=on", async () => {
    const pw = "switch-on-test-password-24";
    await env.DB.prepare("INSERT INTO support_settings (key, value, updated_at) VALUES (?, ?, 0)").bind(REVIEWER_SETTING_KEY, await hashPassword(pw, new Uint8Array(16).fill(9), 20_000)).run();
    const res = (await handleApi(new Request(`${ORIGIN}/api/auth/reviewer-login`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: "play-review@aaiixz.com", password: pw }) }), { ...E, REVIEWER_LOGIN: "off" } as Env))!;
    expect(res.status).toBe(404);
  });
});

describe("#reviewer-switch-on-prep: config + ขั้นตอน", () => {
  it("wrangler production vars: REVIEWER_SHELL_SSO=on · ไม่มี REVIEWER_LOGIN/รหัส/hash ใน repo", () => {
    const prod = wrangler.slice(wrangler.indexOf('"production"'));
    expect(prod).toMatch(/"REVIEWER_SHELL_SSO":\s*"on"/);
    expect(wrangler).not.toMatch(/"REVIEWER_LOGIN"\s*:/);
    expect(wrangler).not.toMatch(/pbkdf2-sha256/);
  });
  it("docs: ลำดับเปิด + ตรวจหลัง deploy + วิธีปิดกลับ", () => {
    for (const s of ["REVIEWER_SHELL_SSO", "ปิดกลับ", "ลำดับเปิด", "/_shell/sso/reviewer", "ยังไม่สุ่มรหัส"]) expect(docs).toContain(s);
  });
});
