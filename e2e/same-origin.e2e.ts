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

/** nav.js v2 ตัวจริง (ไฟล์ ARENA_NAV_JS · global-setup ดึงครั้งเดียวต่อรอบ · #e2e-timing-fix) — ไม่ได้ = ข้ามเทสที่ใช้ */
let realNav: string | null | undefined;
async function loadRealNav(): Promise<string | null> {
  if (realNav !== undefined) return realNav;
  try {
    realNav = process.env.ARENA_NAV_JS
      ? readFileSync(process.env.ARENA_NAV_JS, "utf8")
      : await fetch(process.env.ARENA_NAV_URL ?? "https://app.aaiixz.com/_shell/nav.js", { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.text() : null));
  } catch {
    realNav = null;
  }
  if (realNav && !/arena-top-hide/.test(realNav)) realNav = null;
  return realNav ?? null;
}

const log: string[] = [];
async function openApp(browser: Browser, w: number, h: number, standalone = false, real = false) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h } });
  // ล็อกอินเดิม (คุกกี้ host-only ของ localhost) → ย้ายมาเป็นของ app.aaiixz.com (จำลองว่าล็อกอินผ่าน SSO บน origin นี้แล้ว)
  const st = JSON.parse(readFileSync(`${STATE}/nok.json`, "utf8")) as { cookies: { name: string; value: string }[] };
  await ctx.addCookies([...st.cookies.filter((c) => c.name !== "lang").map((c) => ({ name: c.name, value: c.value, url: `${APP}/`, secure: true })), { name: "lang", value: "th", url: `${APP}/` }]);
  const stray: string[] = [];
  log.length = 0;
  await ctx.route(`${APP}/**`, async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/_shell/nav.js") return real ? r.fulfill({ contentType: "text/javascript", body: realNav ?? "" }) : r.fulfill({ status: 404, body: "" }); // ไม่ใช้ของจริง = stub ของแชท
    if (u.pathname === "/_shell/tokens.css") return r.fulfill({ contentType: "text/css", body: ":root{--arena-white:#FFFFFF}" }); // #tokens-css: สีกลางของ shell (ไฟล์ของ shell โดยตั้งใจ · แบบเดียวกับ nav-early.css)
    if (u.pathname === "/_shell/nav-early.css") return r.fulfill({ contentType: "text/css", body: ":root{--arena-top-h:56px}" }); // #nav-early-css สัญญา §3d (ไฟล์ของ shell โดยตั้งใจ)
    if (u.pathname === "/chat" || u.pathname.startsWith("/chat/")) {
      const T0 = Date.now();
      log.push(`${T0 % 1e6} > ${r.request().method()} ${r.request().resourceType()} ${u.pathname.slice(0, 60)}${u.search.slice(0, 20)}`);
      // Worker route app.aaiixz.com/chat* → Worker เดียวกัน (ในเครื่อง = localhost) · Host เดิม = Worker เห็น https://app.aaiixz.com/chat/...
      const headers: Record<string, string> = { ...(await r.request().allHeaders()), host: "app.aaiixz.com" };
      // คุกกี้: WebKit ไม่ใส่ Cookie ในคำขอที่ถูกดัก (ทั้ง headers()/allHeaders()) → ประกอบจากคุกกี้ของ context ตาม URL เอง (ทุกเบราว์เซอร์)
      const jar = await ctx.cookies(r.request().url());
      if (jar.length) headers.cookie = jar.map((c) => `${c.name}=${c.value}`).join("; ");
      try {
        const res = await r.fetch({ url: LOCAL + u.pathname + u.search, headers, maxRedirects: 0 });
        const out = { ...res.headers() };
        if (out.location?.startsWith(LOCAL)) out.location = APP + out.location.slice(LOCAL.length);
        // ตัวเนื้อหาที่ได้ถูกถอดแล้ว — ไม่ส่งต่อ header การบีบอัด/chunked (ไม่งั้น redirect เปล่า = หน้า error ของเบราว์เซอร์)
        for (const k of ["content-encoding", "transfer-encoding", "content-length"]) delete out[k];
        // redirect ของหน้า (เช่น ?lang= → 302): Playwright ไม่ดักคำขอถัดจาก redirect ที่ route ตอบเอง (หลุดออกเน็ตจริง)
        // → ตอบหน้าเล็กที่ไปต่อด้วย location.replace (คุกกี้จาก Set-Cookie ติดเหมือนเดิม) · เฉพาะในเทส
        if (res.status() >= 300 && res.status() < 400 && r.request().isNavigationRequest() && out.location) {
          const { location, ...rest } = out;
          // #arena-hsts: 302 ของ worker มี CSP แบบ API (default-src 'none'; sandbox) → หน้าเล็กของเทสต์นี้ไม่ใช่ response ของแอป ห้ามพก CSP นั้นไป (บล็อกสคริปต์ไปต่อ)
          // header อื่นยังส่งต่อ (Set-Cookie ฯลฯ) · ตัว 302 เองตรวจ header ครบแล้วในเทสต์ "arena.aaiixz.com เดิมยังใช้ได้"
          delete rest["content-security-policy"];
          return await r.fulfill({ status: 200, headers: { ...rest, "content-type": "text/html" }, body: `<!doctype html><script>location.replace(${JSON.stringify(location)})</script>` });
        }
        const ok = await r.fulfill({ response: res, headers: out });
        log.push(`${Date.now() % 1e6} < ${res.status()} ${Date.now() - T0}ms ${u.pathname.slice(0, 60)}`);
        return ok;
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
  await ctx.addInitScript(() => {
    const L = ((window as unknown as { __d: string[] }).__d = []) as string[];
    const at = () => Math.round((performance.timeOrigin + performance.now()) % 1e6);
    const nm = (e: EventTarget | null) => { const x = e as HTMLElement | null; return x?.tagName ? `${x.tagName}.${String(x.getAttribute?.("class")).slice(0, 30)}#${x.id}` : String(x); };
    for (const t of ["pointerdown", "pointerup", "click"]) {
      window.addEventListener(t, (e) => { const b = document.querySelector(".chat .app-top .back")?.getBoundingClientRect(); L.push(`${at()} ${t} ${nm(e.target)} @${(e as MouseEvent).clientX},${(e as MouseEvent).clientY} back=${b && [b.x, b.y, b.width].map(Math.round)}`); }, true);
      window.addEventListener(t, (e) => L.push(`${at()} ${t} จบ prevented=${e.defaultPrevented}`));
    }
    const f = window.fetch;
    window.fetch = (...a) => { const n = String((a[0] as unknown as { url?: string }).url ?? a[0]).slice(-70); L.push(`${at()} fetch ${n}`); const p = f(...a); p.then((r) => L.push(`${at()} fetched ${r.status} ${n}`), (e) => L.push(`${at()} fetch-fail ${e} ${n}`)); return p; };
    const b = history.back.bind(history);
    history.back = () => { L.push(`${at()} history.back len=${history.length}`); b(); };
    const R = history.replaceState.bind(history), P = history.pushState.bind(history);
    history.replaceState = (d, t, u) => { L.push(`${at()} replaceState ${u}`); R(d, t, u); };
    history.pushState = (d, t, u) => { L.push(`${at()} pushState ${u}`); P(d, t, u); };
    window.addEventListener("popstate", () => L.push(`${at()} popstate`));
  });
  const page = await ctx.newPage();
  const foreign: string[] = [];
  page.on("request", (q: Request) => {
    const o = new URL(q.url()).origin;
    if (o !== APP && !q.url().startsWith("data:") && !q.url().startsWith("blob:")) foreign.push(q.url());
  });
  return { ctx, page, stray, foreign };
}

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

for (const [w, h] of VIEWS.filter(([w]) => w >= 1024)) {
  test(`app.aaiixz.com ${w}×${h}: กดแชทจาก shell → หน้าแชท origin เดียวกัน · ห้อง · ย้อนกลับ`, async ({ browser, browserName }) => {
    const { ctx, page, stray, foreign } = await openApp(browser, w, h);
    await page.goto(`${APP}/`);
    await page.click("#go-chat");
    await expect(page).toHaveURL(`${APP}/chat/home`);
    // origin ของ shell = โหมด Super Apps เสมอ (ไม่ต้องมี ?app=superapp)
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    await expect(page.getByTestId("arena-top")).toBeVisible({ timeout: 12_000 }); // nav.js โหลดหลัง hydrate (กันพลาด 6 วิ)
    await expect(page.getByTestId("arena-nav")).toBeVisible({ timeout: 12_000 });
    await expect(page.locator(".chatrow").first()).toBeVisible();
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/app-origin-home-${w}x${h}-${browserName}.png` });
    await page.goto(`${APP}/chat/c/${encodeURIComponent(data().dm)}`);
    await expect(page.locator(".composer textarea")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`^${APP}/chat/c/`));
    const errs: string[] = [];
    page.on("console", (m) => errs.push(m.text().slice(0, 200)));
    page.on("pageerror", (m) => errs.push(String(m).slice(0, 200)));
    const ev = () => page.evaluate(() => { const b = document.querySelector(".chat .app-top .back"); return { rs: document.readyState, len: history.length, st: JSON.stringify(history.state)?.slice(0, 300), hyd: b ? Object.keys(b).some((k) => k.startsWith("__reactProps")) : null, backs: document.querySelectorAll(".back").length, d: (window as unknown as { __d: string[] }).__d.slice(-60), href: location.pathname }; });
    const before = await ev();
    log.push(`${Date.now() % 1e6} CLICK`);
    await page.locator(".chat .app-top .back").first().click();
    log.push(`${Date.now() % 1e6} CLICKED`);
    try {
      await expect(page).toHaveURL(`${APP}/chat/home`);
    } catch (e) {
      const at5 = await ev();
      const t = Date.now();
      const late = await page.waitForURL(`${APP}/chat/home`, { timeout: 20_000 }).then(() => `มาช้า ${Date.now() - t}ms`, () => "ไม่มา");
      console.log("DIAG", w, h, JSON.stringify({ before, at5, late, errs, log: log.slice(-25) }, null, 1));
      throw e;
    }
    expect(stray, "คำขอไปรากของ shell").toEqual([]);
    expect(foreign.filter((u) => !u.startsWith("https://lh3.googleusercontent.com")), "คำขอหลุดออกนอก app.aaiixz.com").toEqual([]);
    await ctx.unrouteAll({ behavior: "ignoreErrors" });
    await ctx.close();
  });
}

test("app.aaiixz.com standalone (แอปที่ติดตั้ง) 390×844: แท็บ เพื่อน/ตั้งค่า อยู่ใน origin เดียว · ไม่มี SW/manifest ของแชทซ้อน", async ({ browser, browserName }) => {
  const { ctx, page, stray } = await openApp(browser, 390, 844, true);
  await page.goto(`${APP}/chat/home`);
  await expect(page.getByTestId("arena-top")).toBeVisible({ timeout: 12_000 }); // nav.js โหลดหลัง hydrate (กันพลาด 6 วิ)
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  const tabs = page.getByTestId("wa-toptabs");
  await expect(tabs).toHaveCount(1); // โครงระหว่างโหลดมีแท็บซ้ำ → รอหน้าจริง
  await tabs.locator('a[href="/chat/friends"]').click();
  await expect(page).toHaveURL(`${APP}/chat/friends`);
  await tabs.locator('a[href="/chat/settings"]').click();
  await expect(page).toHaveURL(`${APP}/chat/settings`);
  // โลโก้ A → หน้าหลักของแอป (origin เดียวกัน)
  // Firefox: หน้าตั้งค่ายังโหลด/hydrate อยู่ตอนกดครั้งแรก → กดซ้ำได้จนออกไปหน้าแอป
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/") await page.locator("#arena-top [data-arena-logo]").click({ timeout: 2_000 });
    await expect(page).toHaveURL(`${APP}/`, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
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
  await expect(page.locator(".tabbar")).toHaveCount(1); // โครงระหว่างโหลดมีแถบซ้ำ → รอหน้าจริง
  await expect(page.locator(".tabbar")).toBeVisible(); // เว็บปกติไม่เปลี่ยน
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const r = await page.request.get("/friends?x=1", { maxRedirects: 0 });
  expect(r.status()).toBe(308);
  expect(r.headers().location).toBe("/chat/friends?x=1");
  // #arena-hsts: redirect ที่ worker สร้างเอง (/ และหน้าเดิม) + หน้า /chat + API ต้องมี HSTS 1 วัน + header ความปลอดภัยครบ
  const secure = (h: Record<string, string>) => {
    expect(h["strict-transport-security"]).toBe("max-age=86400");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  };
  secure(r.headers());
  const root = await page.request.get("/", { maxRedirects: 0 });
  expect(root.status()).toBe(308);
  expect(root.headers().location).toBe("/chat");
  secure(root.headers());
  const chat = await page.request.get("/chat/home");
  expect(chat.status()).toBe(200);
  secure(chat.headers());
  const zones = await page.request.get("/chat/api/zones");
  expect(zones.status()).toBe(200);
  secure(zones.headers());
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
});

test("nav.js v2 ตัวจริงบน app.aaiixz.com/chat: หัวเดียว · เลือกภาษาบนหัว → แชทเปลี่ยนภาษา (arena_lang) · ห้องซ่อนหัว+แถบ", async ({ browser, browserName }) => {
  test.skip(!(await loadRealNav()), "ไม่มี nav.js v2 ตัวจริง");
  const { ctx, page, stray } = await openApp(browser, 390, 844, false, true);
  await page.goto(`${APP}/chat/home`);
  await expect(page.locator("html")).toHaveClass(/has-arena-top/);
  await page.waitForTimeout(900);
  expect(await page.locator('script[src*="arena-nav-stub"]').count()).toBe(0);
  await expect(page.locator(".chatrow").first()).toBeVisible();
  await page.locator("#arena-top select").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveURL(`${APP}/chat/home`);
  const jar = await ctx.cookies(`${APP}/chat/home`); // รวมคุกกี้ Path=/chat
  expect(jar.find((c) => c.name === "arena_lang")?.value).toBe("en");
  expect(jar.find((c) => c.name === "lang" && c.path === "/chat")?.value).toBe("en"); // คุกกี้ของแชทอยู่ใต้ /chat (สัญญา §7)
  await page.goto(`${APP}/chat/c/${encodeURIComponent(data().dm)}`);
  await expect(page.locator(".composer textarea")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/arena-top-hide/);
  await expect(page.locator("#arena-top")).toBeHidden();
  await expect(page.locator("#arena-nav")).toBeHidden();
  expect(stray).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/app-origin-real-room-390x844-${browserName}.png` });
  await ctx.unrouteAll({ behavior: "ignoreErrors" });
  await ctx.close();
});
