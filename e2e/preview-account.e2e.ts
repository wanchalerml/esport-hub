/**
 * #preview-test-account — แผนล็อกอิน preview เองได้: บัญชีทดสอบ 2 บัญชี (e2e/fixtures/preview-accounts.json)
 * ล็อกอินที่ /chat/preview-login (อีเมล fixture + PREVIEW_LOGIN_SECRET ของ preview) → ไม่ใช่แอดมิน · เป็นเพื่อนกัน · คุย DM กันได้
 * + ตรวจ config: preview กับ production ใช้ D1 คนละก้อน · ARENA_ENV=production มีเฉพาะ env.production
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import fixture from "./fixtures/preview-accounts.json" with { type: "json" };

const BASE = "https://localhost:8790";
const SECRET = "e2e-preview-login-dummy-not-a-secret"; // ค่าปลอมของ e2e ในเครื่อง (playwright.config.ts) · preview จริงใช้ Worker secret
const [A, B] = fixture.accounts;

test("config: preview กับ production ใช้ D1 คนละก้อน + ปิดของทดสอบบน production", () => {
  const w = readFileSync("wrangler.jsonc", "utf8");
  const prodAt = w.indexOf('"production"');
  const top = w.slice(0, prodAt);
  const prod = w.slice(prodAt);
  const dbName = (s: string) => s.match(/"binding":\s*"DB",\s*"database_name":\s*"([^"]+)"/)?.[1];
  expect(dbName(top)).toBe("esport-hub");
  expect(dbName(prod)).toBe("aaiixz-arena");
  expect(top).not.toContain('"ARENA_ENV"');
  expect(prod).toContain('"ARENA_ENV": "production"');
  const ci = readFileSync("scripts/ci-wrangler-config.mjs", "utf8");
  // #d1-read-apac: ชื่อ DB อยู่ scripts/d1-names.mjs ที่เดียว (deploy + d1-read ใช้ร่วมกัน)
  expect(ci).toContain("const DB_NAME = prod ? D1_PROD : D1_PREVIEW");
  const names = readFileSync("scripts/d1-names.mjs", "utf8");
  expect(names).toContain('export const D1_PROD = "aaiixz-arena"');
  expect(names).toContain('export const D1_PREVIEW = "esport-hub"');
});

test("บัญชีทดสอบ A ล็อกอินหน้า preview-login → ส่ง DM ถึง B (เพื่อนกันอัตโนมัติ) · ไม่มีหน้าแอดมิน · อีเมลอื่น = ปฏิเสธ", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ไหลหลัก Chromium");
  async function login(email: string) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 } });
    await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
    const p = await ctx.newPage();
    await p.goto(`${BASE}/chat/preview-login`);
    await p.locator('input[name="email"]').fill(email);
    await p.locator('input[name="secret"]').fill(SECRET);
    await p.locator("form button").click();
    return { ctx, p };
  }
  // B ก่อน (ให้มีบัญชี) แล้ว A
  const b = await login(B.email);
  await b.p.waitForURL((u) => !u.pathname.endsWith("/preview-login"));
  const a = await login(A.email);
  await a.p.waitForURL((u) => !u.pathname.endsWith("/preview-login"));

  // ไม่ใช่แอดมิน
  expect((await a.p.request.get(`${BASE}/chat/api/admin/errors`)).status()).toBe(403);
  // เป็นเพื่อนกัน → เปิด DM แล้วส่งข้อความ
  const friends = (await (await a.p.request.get(`${BASE}/chat/api/friends`)).json()) as { friends: { id: string; username: string }[] };
  const bf = friends.friends.find((f) => f.username === B.username);
  expect(bf).toBeTruthy();
  const csrf = (await a.ctx.cookies()).find((c) => c.name === "__Host-eh_csrf")!.value;
  const dm = (await (await a.p.request.post(`${BASE}/chat/api/dms`, { headers: { "x-csrf-token": csrf, Origin: BASE }, data: { user_id: bf!.id } })).json()) as { id: string };
  expect(dm.id).toBeTruthy();
  const text = `preview hello ${Date.now()}`;
  await a.p.goto(`${BASE}/chat/c/${encodeURIComponent(`dm:${dm.id}`)}`);
  await a.p.locator(".composer textarea").fill(text);
  await a.p.keyboard.press("Enter");
  await b.p.goto(`${BASE}/chat/c/${encodeURIComponent(`dm:${dm.id}`)}`);
  await expect(b.p.getByText(text)).toBeVisible({ timeout: 15_000 });
  await a.ctx.close();
  await b.ctx.close();

  // อีเมลนอก fixture = 403
  const c = await browser.newContext({ ignoreHTTPSErrors: true });
  const r = await c.request.post(`${BASE}/chat/api/auth/preview-login`, { headers: { Origin: BASE }, data: { email: "someone@example.com", secret: SECRET } });
  expect(r.status()).toBe(403);
  await c.close();
});
