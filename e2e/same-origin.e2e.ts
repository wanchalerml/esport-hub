/**
 * #arena-chat-same-origin (Kelvin 8 ธ.ค. 19:53 · ภาพ Android: กดแชทในแอป → หน้าต่างซ้อน X + arena.aaiixz.com)
 * แชทเปิดที่ app.aaiixz.com/chat/... = origin เดียวกับแอป → ไม่มีหน้าต่างซ้อน
 * เทสต์: app.aaiixz.com ถูกดักทั้งหมด — รากเป็น shell จำลอง · /chat/* ส่งต่อไป Worker ในเครื่อง (แทน Worker route จริง)
 * ตรวจ: ทุกคำขอของหน้าแชทอยู่บน app.aaiixz.com/chat (ไม่หลุดไป arena/รากของ shell) · ล็อกอินเดิม · แถบ/หัว shell · 11 จอ + standalone
 */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page, type Request } from "@playwright/test";

const STATE = ".e2e/state";
const SHOTS = "docs/review/arena-nav";
const APP = "https://app.aaiixz.com";
const LOCAL = "https://localhost:8790";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };

const VIEWS: [number, number][] = [
  [320, 568], [360, 780], [375, 667], [390, 844], [412, 915], [430, 932],
  [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080],
];

async function openApp(browser: Browser, w: number, h: number, standalone = false) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h } });
  // ล็อกอินเดิม (คุกกี้ host-only ของ localhost) → ย้ายมาเป็นของ app.aaiixz.com (จำลองว่าล็อกอินผ่าน SSO บน origin นี้แล้ว)
  const st = JSON.parse(readFileSync(`${STATE}/nok.json`, "utf8")) as { cookies: { name: string; value: string }[] };
  await ctx.addCookies([...st.cookies.filter((c) => c.name !== "lang").map((c) => ({ name: c.name, value: c.value, url: `${APP}/`, secure: true })), { name: "lang", value: "th", url: `${APP}/` }]);
  const stray: string[] = [];
  await ctx.route(`${APP}/**`, async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/_shell/nav.js") return r.fulfill({ status: 404, body: "" }); // ของจริงยังไม่มี v2 → stub ของแชท
    if (u.pathname === "/chat" || u.pathname.startsWith("/chat/")) {
      // Worker route app.aaiixz.com/chat* → Worker เดียวกัน (ในเครื่อง = localhost) · Host เดิม = Worker เห็น https://app.aaiixz.com/chat/...
      const headers = { ...r.request().headers(), host: "app.aaiixz.com" };
      try {
        const res = await r.fetch({ url: LOCAL + u.pathname + u.search, headers, maxRedirects: 0 });
        const out = { ...res.headers() };
        if (out.location?.startsWith(LOCAL)) out.location = APP + out.location.slice(LOCAL.length);
        return await r.fulfill({ response: res, headers: out });
      } catch {
        return; // context ปิดระหว่างคำขอค้าง (เทสจบแล้ว) — ไม่ใช่ความผิดของแอป
      }
    }
    if (u.pathname !== "/") stray.push(u.pathname); // คำขอหลุดไปรากของ shell (เช่น /api/...) = ผิด
    return r.fulfill({ contentType: "text/html", body: `<!doctype html><title>shell</title><h1 id="shell-page">shell</h1><a id="go-chat" href="/chat/home">chat</a>` });
  });
  if (standalone) {
    await ctx.addInitScript(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => (/display-mode:\s*standalone/.test(q) ? ({ ...mm(q), matches: true, media: q } as MediaQueryList) : mm(q));
    });
  }
  const page = await ctx.newPage();
  const foreign: string[] = [];
  page.on("request", (q: Request) => {
    const o = new URL(q.url()).origin;
    if (o !== APP && !q.url().startsWith("data:") && !q.url().startsWith("blob:")) foreign.push(q.url());
  });
  return { ctx, page, stray, foreign };
}

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

for (const [w, h] of VIEWS) {
  test(`app.aaiixz.com ${w}×${h}: กดแชทจาก shell → หน้าแชท origin เดียวกัน · ห้อง · ย้อนกลับ`, async ({ browser, browserName }) => {
    const { ctx, page, stray, foreign } = await openApp(browser, w, h);
    await page.goto(`${APP}/`);
    await page.click("#go-chat");
    await expect(page).toHaveURL(`${APP}/chat/home`);
    // origin ของ shell = โหมด Super Apps เสมอ (ไม่ต้องมี ?app=superapp)
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    await expect(page.getByTestId("arena-top")).toBeVisible();
    await expect(page.getByTestId("arena-nav")).toBeVisible();
    await expect(page.locator(".chatrow").first()).toBeVisible();
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/app-origin-home-${w}x${h}-${browserName}.png` });
    await page.goto(`${APP}/chat/c/${encodeURIComponent(data().dm)}`);
    await expect(page.locator(".composer textarea")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`^${APP}/chat/c/`));
    await page.locator(".chat .app-top .back").first().click();
    await expect(page).toHaveURL(`${APP}/chat/home`);
    expect(stray, "คำขอไปรากของ shell").toEqual([]);
    expect(foreign.filter((u) => !u.startsWith("https://lh3.googleusercontent.com")), "คำขอหลุดออกนอก app.aaiixz.com").toEqual([]);
    await ctx.unrouteAll({ behavior: "ignoreErrors" });
    await ctx.close();
  });
}

test("app.aaiixz.com standalone (แอปที่ติดตั้ง) 390×844: แท็บ เพื่อน/ตั้งค่า อยู่ใน origin เดียว · ไม่มี SW/manifest ของแชทซ้อน", async ({ browser, browserName }) => {
  const { ctx, page, stray } = await openApp(browser, 390, 844, true);
  await page.goto(`${APP}/chat/home`);
  await expect(page.getByTestId("arena-top")).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  const tabs = page.getByTestId("wa-toptabs");
  await tabs.locator('a[href="/chat/friends"]').click();
  await expect(page).toHaveURL(`${APP}/chat/friends`);
  await tabs.locator('a[href="/chat/settings"]').click();
  await expect(page).toHaveURL(`${APP}/chat/settings`);
  // โลโก้ A → หน้าหลักของแอป (origin เดียวกัน)
  await page.locator("#arena-top [data-arena-logo]").click();
  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.locator("#shell-page")).toBeVisible();
  expect(stray).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/app-origin-standalone-390x844-${browserName}.png` });
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
});

test("arena.aaiixz.com เดิมยังใช้ได้: รากเดิม → /chat/... (ลิงก์/บุ๊กมาร์ก/แอปที่ติดตั้งไว้)", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/nok.json` });
  const page = await ctx.newPage();
  await page.goto("/home");
  await expect(page).toHaveURL(/\/chat\/home$/);
  await expect(page.locator(".tabbar")).toBeVisible(); // เว็บปกติไม่เปลี่ยน
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const r = await page.request.get("/friends?x=1", { maxRedirects: 0 });
  expect(r.status()).toBe(308);
  expect(r.headers().location).toBe("/chat/friends?x=1");
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
});
