/** #reviewer-rotate-csrf: สุ่มรหัส/ปิดผู้ตรวจที่หน้า admin ต้องผ่าน csrf · ไล่ fetch ดิบที่ส่ง POST/PUT/PATCH/DELETE โดยไม่มี csrf */
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createSession, clearSessionCache } from "../src/server/auth/session";
import { REVIEWER_SETTING_KEY } from "../src/server/auth/reviewer-login";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const E = env as unknown as Env;

async function sessionFor(userId: string) {
  const s = await createSession(makeCtx(E, userId), userId);
  return { cookie: `__Host-eh_sid=${s.token}; __Host-eh_csrf=${s.csrf}`, csrf: s.csrf };
}
const call = async (path: string, method: string, cookie: string, csrf?: string) =>
  (await handleApi(new Request(`${ORIGIN}${path}`, { method, headers: { Origin: ORIGIN, Cookie: cookie, ...(csrf ? { "x-csrf-token": csrf } : {}) } }), E))!;

beforeEach(async () => {
  clearSessionCache();
  await env.DB.prepare("DELETE FROM support_settings WHERE key = ?").bind(REVIEWER_SETTING_KEY).run();
});

describe("#reviewer-rotate-csrf: API ฝั่งเซิร์ฟเวอร์", () => {
  it("super admin + csrf ถูก: rotate = 200 + รหัส 24 ตัว (no-store) · GET สถานะ = เปิด · DELETE = 200 แล้วปิด", async () => {
    const sup = await mkUser({ admin: true });
    await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(sup).run();
    const { cookie, csrf } = await sessionFor(sup);
    const r = await call("/api/admin/reviewer-login/rotate", "POST", cookie, csrf);
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(((await r.json()) as { password: string }).password).toHaveLength(24);
    expect(await (await call("/api/admin/reviewer-login", "GET", cookie)).json()).toMatchObject({ enabled: true, hasPassword: true });
    expect((await call("/api/admin/reviewer-login", "DELETE", cookie, csrf)).status).toBe(200);
    expect(await (await call("/api/admin/reviewer-login", "GET", cookie)).json()).toMatchObject({ enabled: false, hasPassword: false });
  });

  it("ไม่มี header x-csrf-token (fetch ดิบ) = 403 csrf_token ทั้ง rotate และ DELETE · token ผิด = 403 · ไม่เปลี่ยนสถานะ", async () => {
    const sup = await mkUser({ admin: true });
    await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(sup).run();
    const { cookie } = await sessionFor(sup);
    for (const [path, method] of [["/api/admin/reviewer-login/rotate", "POST"], ["/api/admin/reviewer-login", "DELETE"]] as const) {
      for (const csrf of [undefined, "wrong-token"]) {
        const r = await call(path, method, cookie, csrf);
        expect(r.status, `${method} ${csrf}`).toBe(403);
        expect(await r.json()).toEqual({ error: "csrf_token" });
      }
    }
    expect(await env.DB.prepare("SELECT 1 FROM support_settings WHERE key = ?").bind(REVIEWER_SETTING_KEY).first()).toBeNull();
  });

  it("csrf ถูกแต่ไม่ใช่ super admin = 403 super_admin_only (รหัสไม่ถูกสร้าง)", async () => {
    const adm = await mkUser({ admin: true });
    const { cookie, csrf } = await sessionFor(adm);
    const r = await call("/api/admin/reviewer-login/rotate", "POST", cookie, csrf);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "super_admin_only" });
    expect(await env.DB.prepare("SELECT 1 FROM support_settings WHERE key = ?").bind(REVIEWER_SETTING_KEY).first()).toBeNull();
  });
});

describe("#reviewer-rotate-csrf: ไล่ client ที่ใช้ fetch ดิบกับ POST/PUT/PATCH/DELETE", () => {
  const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx", "../src/lib/**/*.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  // หน้าล็อกอินก่อนมีเซสชัน (ไม่มี session = checkCsrf ไม่ตรวจ) · ใช้ fetch ดิบได้
  const PRE_LOGIN = ["/preview-login/PreviewLoginForm.tsx"];

  it("ทุก fetch ดิบที่ส่ง method เขียน ต้องมี x-csrf-token (หรือใช้ api()) · ยกเว้นหน้าก่อนล็อกอิน", () => {
    const bad: string[] = [];
    for (const [f, s] of Object.entries(src)) {
      if (f.endsWith("/lib/api.ts") || PRE_LOGIN.some((p) => f.endsWith(p))) continue;
      for (const m of s.matchAll(/\bfetch\(/g)) {
        let d = 0;
        let end = m.index! + 800;
        for (let i = m.index! + 5; i < s.length; i++) {
          if (s[i] === "(") d++;
          else if (s[i] === ")" && d-- === 0) {
            end = i;
            break;
          }
        }
        const call = s.slice(m.index!, end);
        if (/method:\s*["'`](POST|PUT|PATCH|DELETE)["'`]/.test(call) && !/csrf/i.test(call)) bad.push(`${f}:${s.slice(0, m.index!).split("\n").length}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("ReviewerAdmin ใช้ api() (ไม่ใช่ fetch ดิบ) · แสดงรหัสข้อผิดพลาดสั้น ๆ", () => {
    const s = Object.entries(src).find(([f]) => f.endsWith("/admin/reviewer/ReviewerAdmin.tsx"))![1];
    expect(s).toContain('from "@/lib/api"');
    expect(s).not.toMatch(/\bfetch\(/);
    expect(s).toContain("{t.failed} ({err})");
  });
});
