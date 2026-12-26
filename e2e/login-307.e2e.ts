/**
 * #login-307 (แผน v47): ไม่มี cookie session → 307 ไป /login?next= ก่อนเริ่ม stream (เดิม 200 + หน้าโหลดแวบ + meta refresh)
 * ด่านที่ worker ดูแค่ "มี cookie ไหม" · requirePage() ยังตรวจจริง (cookie ปลอม = ยังเข้าไม่ได้) · RSC/prefetch/POST ไม่เปลี่ยน
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const ORIGIN = "https://localhost:8790";
const dm = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm;
const pages = () => ["/home", "/games", "/friends", "/friends/add", "/servers", "/settings", "/settings/games", `/c/${encodeURIComponent(dm())}`];

test("ไม่มี cookie: ทุกหน้าในรายการ = 307 → /chat/login?next=<เส้นทาง+query> · header ความปลอดภัยครบ · ?app=superapp ติดไป", async ({ playwright }) => {
  const r = await playwright.request.newContext({ baseURL: ORIGIN, ignoreHTTPSErrors: true });
  for (const p of pages()) {
    const res = await r.get(`/chat${p}`, { maxRedirects: 0 });
    expect(res.status(), p).toBe(307);
    expect(res.headers().location, p).toBe(`/chat/login?next=${encodeURIComponent(p)}`);
    expect(res.headers()["strict-transport-security"]).toBe("max-age=86400");
    expect(res.headers()["cache-control"]).toBe("no-store");
  }
  // query เดิมอยู่ใน next (เช่น ?answer= ของสายเข้า)
  const room = `/c/${encodeURIComponent(dm())}?answer=video`;
  const a = await r.get(`/chat${room}`, { maxRedirects: 0 });
  expect(a.status()).toBe(307);
  expect(a.headers().location).toBe(`/chat/login?next=${encodeURIComponent(room)}`);
  // โหมด Super Apps (SSO ของ shell): /login ได้ app=superapp
  const s = await r.get("/chat/home?app=superapp", { maxRedirects: 0 });
  expect(s.status()).toBe(307);
  expect(new URL(s.headers().location, ORIGIN).searchParams.get("app")).toBe("superapp");
  // HEAD ก็ 307 · ไม่ตาม redirect แล้วหน้า login ตอบ 200 และ next ไปถึงฟอร์ม
  expect((await r.head("/chat/games", { maxRedirects: 0 })).status()).toBe(307);
  const login = await r.get("/chat/games");
  expect(login.status()).toBe(200);
  expect(login.url()).toContain("/chat/login?next=%2Fgames");
  await r.dispose();
});

test("ไม่มี cookie: RSC/prefetch · POST · help/terms/login/privacy ไม่ถูกด่านนี้", async ({ playwright }) => {
  const r = await playwright.request.newContext({ baseURL: ORIGIN, ignoreHTTPSErrors: true });
  for (const h of [{ RSC: "1" }, { RSC: "1", "Next-Router-Prefetch": "1" }] as Record<string, string>[]) {
    expect((await r.get("/chat/home", { headers: h, maxRedirects: 0 })).status()).not.toBe(307);
  }
  expect((await r.get("/chat/home?_rsc=abc", { maxRedirects: 0 })).status()).not.toBe(307);
  expect((await r.post("/chat/home", { maxRedirects: 0, data: "" })).status()).not.toBe(307);
  for (const p of ["/chat/help", "/chat/terms", "/chat/privacy", "/chat/login"]) expect((await r.get(p, { maxRedirects: 0 })).status(), p).toBe(200);
  await r.dispose();
});

test("มี session จริง: ทุกหน้าในรายการ = 200 เหมือนเดิม", async ({ playwright }) => {
  const r = await playwright.request.newContext({ baseURL: ORIGIN, ignoreHTTPSErrors: true, storageState: `${STATE}/nok.json` });
  for (const p of pages()) expect((await r.get(`/chat${p}`, { maxRedirects: 0 })).status(), p).toBe(200);
  await r.dispose();
});

test("cookie ปลอม/หมดอายุ: ด่าน worker ปล่อยผ่าน แต่ requirePage() ยังพาไป login · ไม่เห็นข้อมูล", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block" });
  await ctx.addCookies([{ name: "__Host-eh_sid", value: "bogus-expired-token", url: `${ORIGIN}/`, secure: true, httpOnly: true }]);
  const page = await ctx.newPage();
  const first = await page.request.get("/chat/home", { maxRedirects: 0 });
  expect(first.status()).not.toBe(307); // ไม่ใช่ด่านนี้ — requirePage() ตัดสิน
  await page.goto("/chat/home");
  await page.waitForURL(/\/chat\/login\?next=%2Fhome/);
  await expect(page.locator(".tabbar")).toHaveCount(0);
  await ctx.close();
});
