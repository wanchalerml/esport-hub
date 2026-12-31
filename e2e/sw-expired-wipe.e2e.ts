/**
 * #sw-expired-wipe (แผน v47): cookie ยังอยู่แต่ session หมด → หน้าเป็น 200 + <meta id="__next-page-redirect"> (redirect หลัง stream)
 * SW: ปลายทาง /login = ล้าง cache ผู้ใช้ทั้งหมด + ไป login ไม่วนโหลด · session ดี/ข้อความแชทที่มีคำนั้น/ออฟไลน์ = ไม่ล้าง
 * Chromium · service worker เปิด · บัญชีแยก e2e_sw1-3 จาก global-setup (ไม่ชนเทสต์อื่น · ไม่ล็อกอินอีเมลซ้ำ)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, request, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { swDm: string }).swDm)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "service worker + Cache Storage (state ร่วม) — Chromium");
  browser = await chromium.launch({ args: ["--ignore-certificate-errors"] });
});
test.afterAll(async () => browser?.close());

/** session ของบัญชีแยก (ได้ตอนสมัครใน global-setup) + service worker คุมหน้า + เก็บ /home */
async function open(who: "sw1" | "sw2" | "sw3"): Promise<{ c: BrowserContext; p: Page }> {
  const c = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "allow", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json` });
  await c.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const p = await c.newPage();
  await p.goto(`${BASE}/chat/home`);
  await p.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15_000 });
  await p.reload();
  await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  return { c, p };
}
const cached = (p: Page) => p.evaluate(async () => ((await caches.keys()).includes("arena-pages-v2") ? (await (await caches.open("arena-pages-v2")).keys()).map((r) => new URL(r.url).pathname) : []));
const swUser = (p: Page) => p.evaluate(async () => { const r = await (await caches.open("arena-meta")).match("/__user"); return r ? await r.json() : null; });
async function cachePages(p: Page, paths: string[]) {
  for (const path of paths) {
    await p.goto(`${BASE}/chat${path}`);
    await expect.poll(async () => (await cached(p)).includes(`/chat${path}`), { timeout: 10_000 }).toBe(true);
  }
}
/** ทำให้ session หมดฝั่ง server โดย cookie ในเบราว์เซอร์ยังอยู่ (ออกจากระบบจากที่อื่นด้วย token เดียวกัน) */
async function expireSession(c: BrowserContext) {
  const jar = await c.cookies(BASE);
  const csrf = decodeURIComponent(jar.find((k) => k.name === "__Host-eh_csrf")?.value ?? "");
  const r = await request.newContext({ baseURL: BASE, ignoreHTTPSErrors: true, storageState: { cookies: jar, origins: [] }, extraHTTPHeaders: { origin: BASE, "x-csrf-token": csrf } });
  expect((await (await r.get("/chat/api/auth/session")).json()).user).not.toBeNull(); // ยังเป็น session ของบัญชีนี้
  expect((await r.post("/chat/api/auth/logout")).ok()).toBe(true);
  expect((await (await r.get("/chat/api/auth/session")).json()).user).toBeNull(); // หมดแล้วฝั่ง server
  await r.dispose();
  expect((await c.cookies(BASE)).some((k) => k.name === "__Host-eh_sid")).toBe(true);
}

test("cookie ยังอยู่แต่ session หมด: หน้าเป็น 200 + meta เด้ง → SW ล้าง cache ผู้ใช้ทุกหน้า · ไป login ไม่วนโหลดซ้ำ", async () => {
  const { c, p } = await open("sw1");
  await cachePages(p, ["/home", "/friends", "/timeline"]);
  expect((await cached(p)).length).toBeGreaterThanOrEqual(3);
  expect(await swUser(p)).not.toBeNull();
  await expireSession(c);
  // ยืนยันรูปแบบที่ SW จับ: หน้าเด้งของ Next คือแท็ก meta (ไม่ใช่ 3xx)
  // cache session ใน isolate (≤ 10 วิ · session.ts) → รอจนหน้าจากเซิร์ฟเวอร์เด้งจริง (ไม่ผ่าน SW)
  await expect
    .poll(async () => {
      const r = await p.request.get(`${BASE}/chat/home`, { maxRedirects: 0 });
      return `${r.status()} ${/<meta\b[^>]*id="__next-page-redirect"[^>]*url=\/chat\/login/.test(await r.text())}`;
    }, { timeout: 30_000, intervals: [2000] })
    .toBe("200 true");
  // นับการโหลดเอกสาร /chat/home จริง (สคริปต์รันทุกเอกสารใหม่ ไม่นับ history ฝั่ง client)
  await c.addInitScript(() => {
    if (location.pathname === "/chat/home") sessionStorage.setItem("homeLoads", String(Number(sessionStorage.getItem("homeLoads") || 0) + 1));
  });
  await p.goto(`${BASE}/chat/home`); // เห็นจากเครื่องก่อน → SW เจอหน้าเด้ง → ล้าง + โหลดใหม่ → login
  await p.waitForURL(/\/chat\/login/, { timeout: 20_000 });
  await expect.poll(() => cached(p), { timeout: 10_000 }).toEqual([]);
  expect(await swUser(p)).toBeNull();
  await p.waitForTimeout(3000); // ไม่วนกลับไป /home
  expect(new URL(p.url()).pathname).toBe("/chat/login");
  // โหลด /home 2 ครั้ง: จากเครื่อง 1 + โหลดใหม่หลังล้าง 1 (หน้าเด้งพาไป login) · ไม่วน
  expect(Number(await p.evaluate(() => sessionStorage.getItem("homeLoads")))).toBeLessThanOrEqual(2);
  await c.close();
});

test("session ดี: ข้อความแชทที่มีคำว่า __next-page-redirect / NEXT_REDIRECT / /login ไม่ทำให้ล้าง · ออฟไลน์ไม่ล้าง", async () => {
  const { c, p } = await open("sw2");
  const text = `<meta id="__next-page-redirect" http-equiv="refresh" content="0;url=/chat/login"> NEXT_REDIRECT /chat/login ${Date.now()}`;
  await p.goto(`${BASE}/chat${dm()}`);
  await p.fill(".composer textarea", text);
  await p.locator(".composer form button[type=submit]").click();
  await expect(p.locator(".bubble", { hasText: "NEXT_REDIRECT" }).last()).toBeVisible();
  // หน้า /home จากเซิร์ฟเวอร์มีข้อความนี้ (ตัวอย่างข้อความล่าสุด · escape แล้ว) แต่ไม่มีแท็ก meta จริง
  // (ห้องเขียนตัวอย่างลง D1 ตามรอบ alarm ~30 วิ → รอจนเห็นจริง)
  await expect.poll(async () => (await (await p.request.get(`${BASE}/chat/home`)).text()).includes("__next-page-redirect"), { timeout: 60_000, intervals: [3000] }).toBe(true);
  const html = await (await p.request.get(`${BASE}/chat/home`)).text();
  expect(html).not.toMatch(/<meta\b[^>]*id="__next-page-redirect"/);
  await cachePages(p, ["/home", dm()]);
  // SW อ่านหน้า /home ที่มีข้อความนั้นแล้วเก็บไว้ (ไม่ล้าง)
  await p.goto(`${BASE}/chat/home`);
  const cachedHome = () => p.evaluate(async () => (await (await (await caches.open("arena-pages-v2")).match(location.origin + "/chat/home"))?.text()) ?? "");
  await expect.poll(async () => (await cachedHome()).includes("__next-page-redirect"), { timeout: 10_000 }).toBe(true);
  // เปิดซ้ำ (จากเครื่อง) ยังอยู่ในห้อง ไม่เด้ง login
  await p.reload();
  await expect(p.locator(".chatrow").first()).toBeVisible();
  await p.goto(`${BASE}/chat${dm()}`);
  await p.reload();
  await expect(p.locator(".composer textarea")).toBeVisible();
  await p.waitForTimeout(1500);
  expect(p.url()).toContain(`/chat${dm()}`);
  expect(await cached(p)).toEqual(expect.arrayContaining(["/chat/home", `/chat${dm()}`]));
  expect(await swUser(p)).not.toBeNull();
  // ออฟไลน์: เปิดจากเครื่องทันที ไม่ล้าง
  await c.setOffline(true);
  await p.goto(`${BASE}/chat/home`);
  await expect(p.locator(".chatrow").first()).toBeVisible();
  await c.setOffline(false);
  expect(await cached(p)).toEqual(expect.arrayContaining(["/chat/home", `/chat${dm()}`]));
  expect(await swUser(p)).not.toBeNull();
  await c.close(); // ไม่ logout = session ค้างเฉย ๆ
});

test("ทาง warm: session หมดแล้ว SW เตรียมหน้าเบื้องหลังเจอหน้าเด้งไป login → ล้าง cache ผู้ใช้ (ไม่เก็บหน้าเด้ง)", async () => {
  const { c, p } = await open("sw3");
  await cachePages(p, ["/home", "/friends"]);
  await expireSession(c);
  await expect
    .poll(async () => /<meta\b[^>]*id="__next-page-redirect"/.test(await (await p.request.get(`${BASE}/chat/timeline`, { maxRedirects: 0 })).text()), { timeout: 30_000, intervals: [2000] })
    .toBe(true);
  // เอา /chat/timeline ออกจากเครื่อง (แอป warm ไว้แล้ว · สด <30 นาที = ข้าม) → warm ยิงจริง
  await p.evaluate(async () => (await caches.open("arena-pages-v2")).delete(location.origin + "/chat/timeline"));
  expect((await cached(p)).length).toBeGreaterThan(0);
  await p.evaluate(() => navigator.serviceWorker.controller!.postMessage({ t: "warm", paths: ["/chat/timeline"] }));
  await expect.poll(() => cached(p), { timeout: 15_000 }).toEqual([]);
  expect(await swUser(p)).toBeNull();
  await c.close();
});

test("ตัวอ่านแท็ก meta ใน sw.js: จับเฉพาะแท็กจริง · ข้อความที่ escape แล้ว/คำลอย ๆ = ไม่ใช่หน้าเด้ง", async () => {
  const r = await request.newContext({ baseURL: BASE, ignoreHTTPSErrors: true });
  const src = await (await r.get("/chat/sw.js")).text(); // ไฟล์ที่เสิร์ฟจริง
  await r.dispose();
  const fn = src.slice(src.indexOf("function pageRedirect("), src.indexOf("/** โหลดหน้าจากเซิร์ฟเวอร์"));
  expect(fn.length).toBeGreaterThan(50);
  const pageRedirect = new Function("self", `${fn}; return pageRedirect;`)({ location: { origin: BASE } }) as (h: string) => string | null;
  const out = (() => {
    return {
      login: pageRedirect('<head><meta id="__next-page-redirect" http-equiv="refresh" content="1;url=/chat/login?next=%2Fhome"/></head>'),
      amp: pageRedirect('<meta id="__next-page-redirect" http-equiv="refresh" content="0;url=/chat/login?next=%2Fhome&amp;app=superapp">'),
      onboarding: pageRedirect('<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=/chat/onboarding"/>'),
      escaped: pageRedirect('<span class="preview">&lt;meta id=&quot;__next-page-redirect&quot; content=&quot;0;url=/chat/login&quot;&gt;</span>'),
      rsc: pageRedirect('self.__next_f.push([1,"\\u003cmeta id=\\"__next-page-redirect\\" content=\\"0;url=/chat/login\\"\\u003e"])'),
      loose: pageRedirect("NEXT_REDIRECT;replace;/chat/login;307; __next-page-redirect /chat/login"),
      noUrl: pageRedirect('<meta id="__next-page-redirect" http-equiv="refresh">'),
    };
  })();
  expect(out).toEqual({ login: "/chat/login", amp: "/chat/login", onboarding: "/chat/onboarding", escaped: null, rsc: null, loose: null, noUrl: "" });
});
