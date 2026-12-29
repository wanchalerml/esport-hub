/**
 * #arena-nav-chat (Kelvin 8 ธ.ค. 16:39 + 16:41) — โหมด Super Apps (?app=superapp) ใช้แถบล่างของ shell (สัญญา #arena-nav v1)
 * ทุกอุปกรณ์ × Chromium/WebKit: แถบ+โลโก้ครบ · ไม่มีแถบซ้อน 2 ชั้น · ไม่ทับช่องพิมพ์/ปุ่มลอย · ไม่เลื่อนข้าง · contrast ≥ 4.5:1
 * เว็บปกติ (ไม่มี ?app) เหมือนเดิม · ยังไม่ล็อกอิน → SSO ของ shell เอง · กล่องแจ้งเตือนจอแคบเรียงตั้ง
 * shell จริงในเทสต์: app.aaiixz.com ถูกดักทั้งหมด (ไม่ออกเน็ต) — nav.js = 404 → stub ของเรา (ทางสำรองจริง) · หรือจำลองของจริง v1/v2
 * #arena-top-chat (Kelvin 8 ธ.ค. 19:53): หัวบนของ shell (#arena-top · สัญญา v2) เหมือนทุกหน้า · หัวเดิมของแชทซ่อน · ห้องแชทใช้หัวห้อง
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const SHOTS = "docs/review/arena-nav";
const SHELL = "https://app.aaiixz.com";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };

const VIEWS: [number, number][] = [
  [320, 568], [360, 780], [375, 667], [390, 844], [412, 915], [430, 932],
  [844, 390], [768, 1024], [1024, 1366], [1280, 800], [1920, 1080],
];

type Shell = "404" | "contract" | "v2" | "real";
/** nav.js v2 ตัวจริงของ Super Apps (#arena-top-retest-chat): ไฟล์ ARENA_NAV_JS (global-setup ดึงครั้งเดียวต่อรอบ · #e2e-timing-fix) · ไม่ได้ = ข้ามเทสชุดนี้ */
const REAL_NAV_URL = process.env.ARENA_NAV_URL ?? "https://app.aaiixz.com/_shell/nav.js";
let realNav: string | null | undefined;
async function loadRealNav(): Promise<string | null> {
  if (realNav !== undefined) return realNav;
  try {
    if (process.env.ARENA_NAV_JS) realNav = readFileSync(process.env.ARENA_NAV_JS, "utf8");
    else {
      const r = await fetch(REAL_NAV_URL, { signal: AbortSignal.timeout(10_000) });
      realNav = r.ok ? await r.text() : null;
    }
  } catch {
    realNav = null;
  }
  if (realNav && !/arena-top-hide/.test(realNav)) realNav = null; // ยังไม่ใช่ v2
  return realNav;
}
/** ดัก shell: nav.js = 404 (ยังไม่ขึ้น → stub) หรือไฟล์ตามสัญญา (จำลองของจริง) · หน้าอื่นของ shell = หน้าเปล่าบอกที่อยู่ */
async function shell(ctx: BrowserContext, mode: Shell = "404") {
  await ctx.route(`${SHELL}/**`, async (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/_shell/nav.js") {
      if (mode === "404") return r.fulfill({ status: 404, body: "not found" });
      if (mode === "real") return r.fulfill({ contentType: "text/javascript", body: realNav ?? "" });
      return r.fulfill({ contentType: "text/javascript", body: mode === "v2" ? CONTRACT_NAV + CONTRACT_TOP : CONTRACT_NAV });
    }
    return r.fulfill({ contentType: "text/html", body: `<!doctype html><title>shell</title><h1 id="shell-page">${url.pathname}</h1>` });
  });
}
/** nav.js จำลองตามสัญญา v1 (แบบย่อ) — พิสูจน์ว่าเราไม่โหลด stub ซ้ำเมื่อของจริงทำงาน */
const CONTRACT_NAV = `(function(){var d=document,h=d.documentElement,n=d.createElement("nav");n.id="shell-real-nav";n.style.cssText="position:fixed;left:0;right:0;bottom:0;height:60px;background:#0A1020";
d.body?d.body.appendChild(n):d.addEventListener("DOMContentLoaded",function(){d.body.appendChild(n)});h.classList.add("has-arena-nav");
function s(){h.style.setProperty("--arena-nav-h",h.classList.contains("arena-nav-hide")?"0px":"60px");n.style.display=h.classList.contains("arena-nav-hide")?"none":"block"}s();
new MutationObserver(s).observe(h,{attributes:true,attributeFilter:["class"]})})()`;
/** หัวบนตามสัญญา v2 (แบบย่อ) */
const CONTRACT_TOP = `;(function(){var d=document,h=d.documentElement,t=d.createElement("header");t.id="shell-real-top";t.innerHTML='<a data-arena-logo href="${SHELL}/">A Arena</a><span data-arena-top-action></span>';
t.style.cssText="position:fixed;left:0;right:0;top:0;height:56px;background:#0A1020;color:#fff";d.body?d.body.prepend(t):d.addEventListener("DOMContentLoaded",function(){d.body.prepend(t)});h.classList.add("has-arena-top");
function s(){var x=h.classList.contains("arena-top-hide");h.style.setProperty("--arena-top-h",x?"0px":"56px");t.style.display=x?"none":"block"}s();
new MutationObserver(s).observe(h,{attributes:true,attributeFilter:["class"]})})()`;

async function open(browser: Browser, w: number, h: number, opts: { state?: boolean | string; shell?: Shell; standalone?: boolean } = {}) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, colorScheme: "light",
    ...(opts.state === false ? {} : { storageState: `${STATE}/${typeof opts.state === "string" ? opts.state : "nok"}.json` }),
  });
  await ctx.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }]);
  await shell(ctx, opts.shell);
  if (opts.standalone) {
    // PWA ติดตั้งแล้ว (display-mode: standalone) + iOS navigator.standalone
    await ctx.addInitScript(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => (/display-mode:\s*standalone/.test(q) ? ({ ...mm(q), matches: true, media: q } as MediaQueryList) : mm(q));
      Object.defineProperty(navigator, "standalone", { get: () => true });
    });
  }
  return { ctx, page: await ctx.newPage() };
}

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const visibleBars = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".tabbar, #arena-nav, #shell-real-nav")].filter((e) => {
      const r = e.getBoundingClientRect();
      return getComputedStyle(e).display !== "none" && r.width > 0 && r.height > 0;
    }).length,
  );
/** หัวบนที่มองเห็น (หัว shell / หัวเดิมของแชท / หัว AaiixZ Arena) — โหมด Super Apps ต้องเหลือ 1 */
const visibleTops = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#arena-top, #shell-real-top, .app > .app-top:not(.has-back), header.top")].filter((e) => {
      const r = e.getBoundingClientRect();
      return getComputedStyle(e).display !== "none" && r.width > 0 && r.height > 0;
    }).length,
  );
const rect = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);

/** contrast ข้อความ vs พื้นจริง (ผสม alpha ขึ้นไปจนเจอพื้นทึบ · gradient = ใช้สีพื้นของ var(--navy-2)) */
const contrastOf = (p: Page, sel: string) =>
  p.locator(sel).first().evaluate((el) => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? ["0", "0", "0", "0"]).map(Number);
    const fg = parse(getComputedStyle(el).color);
    let bg = [0, 0, 0, 0];
    const layers: number[][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      let c = parse(cs.backgroundColor);
      if (c.length < 4) c = [...c, 1];
      if (cs.backgroundImage.includes("gradient") && c[3] === 0) c = [15, 26, 47, 1];
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    if (!layers.length || layers[layers.length - 1][3] < 1) layers.push([255, 255, 255, 1]);
    bg = layers.pop()!;
    for (const l of layers.reverse()) bg = [0, 1, 2].map((i) => l[i] * l[3] + bg[i] * (1 - l[3])).concat(1);
    const a = fg.length > 3 ? fg[3] : 1;
    const f = [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [L1, L2] = [lum(f), lum(bg)].sort((x, y) => y - x);
    return (L1 + 0.05) / (L2 + 0.05);
  });

mkdirSync(SHOTS, { recursive: true });

for (const [w, h] of VIEWS) {
  test(`โหมด Super Apps ${w}×${h}: แถบ shell ชั้นเดียว + โลโก้ + แท็บบน · ห้องแชทซ่อนแถบ`, async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, w, h);
    await page.goto("/home?app=superapp");
    await expect(page.locator("html")).toHaveClass(/has-arena-nav/);
    const nav = page.getByTestId("arena-nav");
    await expect(nav).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("data-arena-tab", "chat");
    expect(await visibleBars(page)).toBe(1); // แถบเดิม Chats/Friends/Settings ออกแล้ว · ไม่ซ้อน 2 ชั้น
    // หัวบนของ shell (#arena-top): โลโก้ A + Arena · ภาษา · หัวเดิม (ไอคอน+Chats+ภาษา) ซ่อน → หัวเดียว
    const top = page.getByTestId("arena-top");
    await expect(top).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/has-arena-top/);
    await expect(top.locator("[data-arena-logo]")).toBeVisible();
    await expect(top.getByTestId("arena-top-lang")).toHaveValue("th");
    expect(await visibleTops(page)).toBe(1);
    const topBox = await rect(page, '[data-testid="arena-top"]');
    expect(topBox.top).toBe(0);
    expect(topBox.height).toBeGreaterThanOrEqual(56);
    const tabs = page.getByTestId("wa-toptabs");
    await expect(tabs).toHaveCount(1); // โครงระหว่างโหลด (TabLoading) มีแท็บย่อยเหมือนกัน → รอให้หน้าจริงแทนที่
    await expect(tabs).toBeVisible();
    expect((await rect(page, '[data-testid="wa-toptabs"]')).top).toBeGreaterThanOrEqual(topBox.bottom - 0.5); // ชื่อหน้า = แท็บย่อยใต้หัว
    await expect(tabs.locator("a")).toHaveCount(3);
    await expect(tabs.locator('a[aria-current="page"]')).toHaveAttribute("href", "/chat/home");
    expect(await noHScroll(page)).toBe(true);
    // ปุ่มลอย (แชทใหม่) อยู่เหนือแถบ shell ไม่ทับ
    const fab = await rect(page, "a.fab");
    const bar = await rect(page, '[data-testid="arena-nav"]');
    const rail = w >= 1024; // v3: ≥1024 แถบซ้าย (rail) · ห้องเป็นสองช่อง คงแถบ+หัว shell
    if (rail) {
      await expect(page.locator("html")).toHaveClass(/arena-nav-rail/);
      expect(fab.left).toBeGreaterThanOrEqual(bar.right - 0.5);
    } else {
      expect(fab.bottom).toBeLessThanOrEqual(bar.top + 0.5);
      // รายการแชทแถวสุดท้ายเลื่อนพ้นแถบได้ (padding ล่าง ≥ ความสูงแถบ)
      const pad = await page.locator(".app-main").evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom));
      expect(pad).toBeGreaterThanOrEqual(bar.height);
    }
    for (const sel of ['[data-testid="wa-toptabs"] a.on span', '[data-testid="wa-toptabs"] a:not(.on) span', '[data-testid="arena-nav"] a[aria-current] span', '[data-testid="arena-nav"] a:not([aria-current]) span', '[data-testid="arena-top"] .at-logo span']) {
      expect(await contrastOf(page, sel), sel).toBeGreaterThanOrEqual(4.5);
    }
    await page.screenshot({ path: `${SHOTS}/home-${w}x${h}-${browserName}.png` });

    // ห้องแชท: แถบ shell ซ่อน · ปุ่มย้อนกลับ + โลโก้ชัด · ช่องพิมพ์ไม่ถูกทับ
    await page.goto(`/c/${encodeURIComponent(data().dm)}`);
    const box = page.locator(".composer textarea");
    await expect(box).toBeVisible();
    if (rail) {
      await expect(page.locator("html")).not.toHaveClass(/arena-nav-hide/);
      await expect(nav).toBeVisible();
      await expect(top).toBeVisible();
      expect((await rect(page, ".chat .app-top")).top).toBeGreaterThanOrEqual(topBox.bottom - 0.5);
      expect((await rect(page, ".room-list")).left).toBeGreaterThanOrEqual(bar.right - 0.5);
    } else {
      await expect(page.locator("html")).toHaveClass(/arena-nav-hide/);
      await expect(nav).toBeHidden();
      await expect(top).toBeHidden(); // ห้องแชทใช้หัวห้อง (ย้อนกลับ+ชื่อ+โทร) แทนหัว shell
      expect(await visibleBars(page)).toBe(0);
      expect((await rect(page, ".chat .app-top")).top).toBe(0);
    }
    await expect(page.locator(".chat .app-top .back").first()).toBeVisible();
    await expect(page.locator(".chat .app-top [data-arena-logo]").first()).toBeVisible();
    const ta = await rect(page, ".composer textarea");
    expect(ta.bottom).toBeLessThanOrEqual(h + 0.5);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--arena-nav-h").trim())).toBe("0px"); // stub โหลดหลัง hydrate
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/room-${w}x${h}-${browserName}.png` });
    // ออกจากห้อง → แถบกลับมา
    await page.locator(".chat .app-top .back").first().click();
    await expect(page).toHaveURL(/\/home/);
    await expect(nav).toBeVisible();
    await expect(top).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(/arena-nav-hide/);
    await ctx.close();
  });
}

test("standalone (ติดตั้ง PWA) 390×844: แถบ+โลโก้ครบ · ชั้นเดียว · ไม่เลื่อนข้าง", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, 390, 844, { standalone: true });
  await page.goto("/home?app=superapp");
  await expect(page.getByTestId("arena-nav")).toBeVisible();
  await expect(page.locator("#arena-top [data-arena-logo]")).toBeVisible();
  expect(await visibleBars(page)).toBe(1);
  expect(await visibleTops(page)).toBe(1);
  expect(await noHScroll(page)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/standalone-390x844-${browserName}.png` });
  await ctx.close();
});

const track = (c: import("@playwright/test").BrowserContext) => {
  const m = new Map<unknown, string>(), t0 = Date.now(), done: string[] = [];
  c.on("request", (r) => void m.set(r, `${Date.now() - t0} ${r.resourceType()} ${r.url().slice(-90)}`));
  c.on("requestfinished", (r) => void (done.push(`${Date.now() - t0} fin ${r.url().slice(-70)}`), m.delete(r)));
  c.on("requestfailed", (r) => void (done.push(`${Date.now() - t0} FAIL ${r.url().slice(-70)} ${r.failure()?.errorText}`), m.delete(r)));
  return (why: string) => { console.log("HANG", why, Date.now() - t0); for (const v of m.values()) console.log("HPEND", v); for (const d of done.slice(-12)) console.log("HLAST", d); };
};
test("โลโก้ A ทุกหน้า → หน้าหลัก Super Apps (app.aaiixz.com/)", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  const dump = track(ctx);
  for (const path of ["/home", "/friends", "/settings", "/settings/notifications", `/c/${encodeURIComponent(data().dm)}`]) {
    await page.goto(`${path}${path === "/home" ? "?app=superapp" : ""}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(async () => {
      dump(`${path} ${page.url()}`);
      console.log("HSTATE", await Promise.race([page.evaluate(async () => JSON.stringify({ rs: document.readyState, vis: document.visibilityState, fonts: document.fonts.status, img: [...document.images].filter((i) => !i.complete).map((i) => i.src.slice(-60)), scripts: document.scripts.length, res: performance.getEntriesByType("resource").length, zero: (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((r) => !r.responseEnd).map((r) => r.name), css: [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].filter((l) => !l.sheet).map((l) => l.href), nav: (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.loadEventEnd, now: performance.now() })), new Promise((r) => setTimeout(() => r("evaluate ค้าง"), 5000))]));
    });
    await expect(page.locator("html")).toHaveClass(/has-arena-nav/);
    // ห้องแชท: หัว shell ถูกซ่อน (arena-nav-hide) หลังหน้าโหลด → รอให้นิ่งก่อน ไม่งั้นจับโลโก้ของหัวที่กำลังหาย
    if (path.startsWith("/c/")) await expect(page.locator("html")).toHaveClass(/arena-nav-hide/);
    else await expect(page.locator("html")).not.toHaveClass(/arena-nav-hide/);
    const logo = page.locator("[data-arena-logo]:visible").first();
    await expect(logo, path).toBeVisible();
    await logo.click();
    await expect(page, path).toHaveURL(`${SHELL}/`);
    await expect(page.locator("#shell-page")).toHaveText("/");
  }
  await ctx.close();
});

test("แท็บบน: เพื่อน / ตั้งค่า ไปถึงจากหน้าแชท · แท็บที่เลือกตรงหน้า", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await page.goto("/home?app=superapp");
  const tabs = page.getByTestId("wa-toptabs");
  await expect(tabs).toHaveCount(1); // โครงระหว่างโหลดมีแท็บซ้ำ → รอหน้าจริง
  await tabs.locator('a[href="/chat/friends"]').click();
  await expect(page).toHaveURL(/\/friends(\?|$)/);
  await expect(tabs.locator('a[aria-current="page"]')).toHaveAttribute("href", "/chat/friends");
  await tabs.locator('a[href="/chat/settings"]').click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(tabs.locator('a[aria-current="page"]')).toHaveAttribute("href", "/chat/settings");
  expect(await visibleBars(page)).toBe(1);
  await page.screenshot({ path: `${SHOTS}/settings-390x844.png` });
  await ctx.close();
});

test("nav.js ของจริง v1 (แถบล่างอย่างเดียว) → stub เติมเฉพาะหัวบน · แถบล่างชั้นเดียว", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844, { shell: "contract" });
  await page.goto("/home?app=superapp");
  await expect(page.locator("#shell-real-nav")).toBeVisible();
  await expect(page.getByTestId("arena-top")).toBeVisible({ timeout: 5000 }); // หลังรอ fallback 800ms
  await expect(page.getByTestId("arena-nav")).toHaveCount(0);
  expect(await visibleBars(page)).toBe(1);
  expect(await visibleTops(page)).toBe(1);
  await page.goto(`/c/${encodeURIComponent(data().dm)}`);
  await expect(page.locator("#shell-real-nav")).toBeHidden();
  await ctx.close();
});

test("nav.js ของจริง v2 (หัว+แถบ) → ไม่โหลด stub เลย · หัวเดียว แถบเดียว · เนื้อหาหลบ --arena-top-h", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844, { shell: "v2" });
  let stub = 0;
  page.on("request", (r) => { if (r.url().includes("arena-nav-stub")) stub++; });
  await page.goto("/home?app=superapp");
  await expect(page.locator("#shell-real-top")).toBeVisible();
  await page.waitForTimeout(1200);
  expect(stub).toBe(0);
  expect(await visibleBars(page)).toBe(1);
  expect(await visibleTops(page)).toBe(1);
  expect((await rect(page, '[data-testid="wa-toptabs"]')).top).toBeGreaterThanOrEqual(56 - 0.5);
  await page.goto(`/c/${encodeURIComponent(data().dm)}`);
  await expect(page.locator("#shell-real-top")).toBeHidden();
  // WebKit: padding ของ body ตามคลาส arena-top-hide หลัง hydrate — รอให้นิ่ง
  await expect.poll(async () => (await rect(page, ".chat .app-top")).top, { timeout: 8_000 }).toBe(0);
  await ctx.close();
});

test("หน้าย่อย (มีปุ่มย้อนกลับ): หัว shell อยู่บน · แถบ ย้อนกลับ+ชื่อ อยู่ใต้หัว ไม่ทับกัน", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await page.goto("/settings/notifications?app=superapp");
  const top = page.getByTestId("arena-top");
  await expect(top).toBeVisible();
  const sub = page.locator(".app > .app-top.has-back");
  await expect(sub.locator(".back")).toBeVisible();
  await expect(sub.locator(".wa-logo")).toBeHidden(); // โลโก้อยู่บนหัว shell แล้ว
  expect((await rect(page, ".app > .app-top.has-back")).top).toBeGreaterThanOrEqual((await rect(page, '[data-testid="arena-top"]')).bottom - 0.5);
  expect(await visibleTops(page)).toBe(1);
  await page.screenshot({ path: `${SHOTS}/subpage-390x844-${browserName}.png` });
  await ctx.close();
});

test("ภาษาบนหัว shell → เปลี่ยนภาษาแชททันที อยู่หน้าเดิม · ?lang= จาก shell ก็ได้", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844, { state: "lang" }); // บัญชีแยก: เปลี่ยนภาษาในโปรไฟล์จริง
  await page.goto("/friends?app=superapp");
  await page.getByTestId("arena-top-lang").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveURL(/\/friends(\?|$)/);
  await expect(page.getByTestId("arena-top-lang")).toHaveValue("en");
  await page.goto("/home?lang=vi");
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByTestId("arena-top-lang")).toHaveValue("vi");
  await ctx.close();
});

test("ยังไม่ล็อกอิน: / และ /home ในโหมด Super Apps → SSO ของ shell เอง (ไม่โชว์หน้า Get started)", async ({ browser }) => {
  for (const start of ["/?app=superapp", "/home?app=superapp"]) {
    const { ctx, page } = await open(browser, 390, 844, { state: false });
    // redirect 302 ข้ามโดเมนไม่ผ่าน route ของ Playwright → ดูคำขอที่เบราว์เซอร์ส่งไปหา shell แทน
    let started = 0;
    page.on("request", (q) => { if (new URL(q.url()).pathname === "/chat/api/auth/sso/start") started++; });
    const sso = page.waitForRequest((r) => r.url().startsWith(`${SHELL}/_shell/sso?state=`) && r.isNavigationRequest());
    await page.goto(start).catch(() => {});
    const r = await sso;
    expect(new URL(r.url()).searchParams.get("state"), start).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(started, start).toBeGreaterThanOrEqual(1); // ผ่าน /api/auth/sso/start ของเรา (WebKit ไม่รายงาน redirectedFrom ข้ามโดเมน)
    await ctx.close();
  }
  // SSO แจ้ง error กลับมา = หน้าล็อกอินปกติ ไม่วนกลับไป SSO
  const { ctx, page } = await open(browser, 390, 844, { state: false });
  await page.goto("/login?app=superapp&error=sso"); // เข้าโหมด + SSO ตอบ error มา
  await expect(page.locator("html")).toHaveClass(/wa-mode/);
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/login\?app=superapp&error=sso/);
  await ctx.close();
});

test("เว็บปกติ (ไม่มี ?app) เหมือนเดิม: ไม่มีแถบ shell/แท็บบน · แถบเดิมครบ · หน้าแรก Get started", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  let navJs = 0;
  page.on("request", (r) => { if (r.url().includes("nav.js") || r.url().includes("arena-nav-stub")) navJs++; });
  await page.goto("/home");
  // streaming: โครง home/loading.tsx (มีแถบของตัวเอง) อยู่คู่หน้าจริงชั่วครู่ → รอจนเหลือแถบเดียวก่อนตรวจ
  await expect(page.locator(".tabbar")).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator(".tabbar")).toBeVisible();
  await expect(page.locator(".tabbar .tab")).toHaveCount(5);
  await expect(page.getByTestId("wa-toptabs")).toBeHidden();
  await expect(page.getByTestId("arena-nav")).toHaveCount(0);
  await expect(page.getByTestId("arena-top")).toHaveCount(0);
  await expect(page.locator(".app-top [data-arena-logo]")).toHaveAttribute("href", "/chat/home");
  await expect(page.locator(".app-top .app-title")).toBeVisible(); // หัวเดิมของเว็บปกติยังอยู่
  await page.goto(`/c/${encodeURIComponent(data().dm)}`);
  await expect(page.locator(".app-top .wa-logo").first()).toBeHidden();
  expect(navJs).toBe(0);
  const anon = await open(browser, 390, 844, { state: false });
  await anon.page.goto("/");
  await expect(anon.page.locator('a[href="/chat/login"]')).toBeVisible();
  await anon.ctx.close();
  await ctx.close();
});

test("กล่องเปิดแจ้งเตือนจอแคบ: ข้อความเต็มกว้าง · ปุ่มอยู่ล่าง", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Notification/PushManager ต่างกันตามเบราว์เซอร์ — ทดสอบ UI ที่ Chromium");
  for (const [w, h] of [[320, 568], [360, 780]] as const) {
    for (const lang of ["en", "th"]) {
      const { ctx, page } = await open(browser, w, h);
      await ctx.addCookies([{ name: "lang", value: lang, url: "https://localhost:8790" }]);
      await ctx.route("**/api/push", (r) =>
        r.request().method() === "GET" ? r.fulfill({ json: { enabled: true, publicKey: "B".repeat(87), devices: 0, hide_content: false, calls: true, msgs: true } }) : r.continue(),
      );
      await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
      await page.goto("/home?app=superapp");
      const bar = page.getByTestId("push-prompt");
      await expect(bar).toBeVisible();
      const b = await bar.boundingBox();
      const text = await bar.locator(".grow").boundingBox();
      const btn = await bar.locator("button.primary").boundingBox();
      expect(text!.width / b!.width, `${w} ${lang}`).toBeGreaterThan(0.6); // ไม่บีบเป็นคอลัมน์แคบ
      expect(btn!.y).toBeGreaterThan(text!.y + 4); // ปุ่มลงแถวล่าง
      expect(btn!.width / b!.width).toBeGreaterThan(0.8);
      expect(await noHScroll(page)).toBe(true);
      await bar.screenshot({ path: `${SHOTS}/push-box-${w}-${lang}.png` });
      await ctx.close();
    }
  }
});

/* #arena-top-retest-chat: nav.js v2 ตัวจริง (ไม่ใช่ stub) — หัวเดียว แถบเดียว · ห้องแชท/จอผู้ช่วยเต็มจอซ่อนทั้งสอง · ช่องพิมพ์ไม่ถูกบัง */
test.describe("nav.js v2 ตัวจริง", () => {
  test.beforeEach(async () => {
    test.skip(!(await loadRealNav()), "ไม่มี nav.js v2 ตัวจริง (ตั้ง ARENA_NAV_JS หรือเน็ตถึง preview)");
  });
  for (const [w, h] of VIEWS) {
    test(`${w}×${h}: หัว+แถบของจริง ชั้นเดียว · ไม่โหลด stub · ห้องแชทซ่อนทั้งสอง · ช่องพิมพ์ไม่ถูกบัง`, async ({ browser, browserName }) => {
      const { ctx, page } = await open(browser, w, h, { shell: "real" });
      await page.goto("/home?app=superapp");
      const html = page.locator("html");
      await expect(html).toHaveClass(/has-arena-nav/);
      await expect(html).toHaveClass(/has-arena-top/);
      await page.waitForTimeout(900); // เกินเวลารอ fallback 800ms → ต้องไม่โหลด stub
      expect(await page.locator('script[src*="arena-nav-stub"]').count()).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { arenaNav?: { version?: number } }).arenaNav?.version)).toBeGreaterThanOrEqual(2); // shell ขึ้น v3 (rail ≥1024) แล้ว
      expect(await visibleTops(page)).toBe(1);
      expect(await visibleBars(page)).toBe(1);
      const top = await rect(page, "#arena-top");
      expect(top.top).toBe(0);
      expect(top.height).toBeGreaterThanOrEqual(56);
      const tabs = page.getByTestId("wa-toptabs");
      await expect(tabs).toHaveCount(1);
      await expect(tabs).toBeVisible();
      expect((await rect(page, '[data-testid="wa-toptabs"]')).top).toBeGreaterThanOrEqual(top.bottom - 0.5);
      const bar = await rect(page, "#arena-nav");
      const rail = await html.evaluate((el) => el.classList.contains("arena-nav-rail"));
      if (rail) expect((await rect(page, "a.fab")).left).toBeGreaterThanOrEqual(bar.right - 0.5);
      else expect((await rect(page, "a.fab")).bottom).toBeLessThanOrEqual(bar.top + 0.5);
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/real-home-${w}x${h}-${browserName}.png` });

      await page.goto(`/c/${encodeURIComponent(data().dm)}`);
      const box = page.locator(".composer textarea");
      await expect(box).toBeVisible();
      if (rail) { // v3 สองช่อง: คงหัว + rail · ห้องเริ่มหลัง rail ใต้หัว
        await expect(html).not.toHaveClass(/arena-nav-hide/);
        await expect(page.locator("#arena-nav")).toBeVisible();
        expect((await rect(page, ".room-list")).left).toBeCloseTo(bar.right, 0);
        expect((await rect(page, ".chat .app-top")).top).toBeGreaterThanOrEqual(top.bottom - 0.5);
      } else {
        await expect(html).toHaveClass(/arena-nav-hide/);
        await expect(html).toHaveClass(/arena-top-hide/);
        await expect(page.locator("#arena-top")).toBeHidden();
        await expect(page.locator("#arena-nav")).toBeHidden();
        expect(await visibleTops(page)).toBe(0);
        expect(await visibleBars(page)).toBe(0);
        expect((await rect(page, ".chat .app-top")).top).toBe(0);
      }
      await box.click();
      const ta = await rect(page, ".composer textarea");
      expect(ta.bottom).toBeLessThanOrEqual(h + 0.5);
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/real-room-${w}x${h}-${browserName}.png` });
      await page.locator(".chat .app-top .back").first().click();
      await expect(page).toHaveURL(/\/home/);
      await expect(page.locator("#arena-top")).toBeVisible();
      await expect(page.locator("#arena-nav")).toBeVisible();
      await expect(html).not.toHaveClass(/arena-top-hide/);
      await ctx.close();
    });
  }
  test("โลโก้ในหัวห้อง → หน้าหลัก Super Apps · ผู้ช่วย (เต็มจอ) ซ่อนทั้งสอง · standalone หัวเดียว", async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, 390, 844, { shell: "real", standalone: true });
    await page.goto("/home?app=superapp");
    await expect(page.locator("html")).toHaveClass(/has-arena-top/);
    expect(await visibleTops(page)).toBe(1);
    await page.screenshot({ path: `${SHOTS}/real-standalone-390x844-${browserName}.png` });
    await page.goto("/support");
    await expect(page.locator("html")).toHaveClass(/arena-top-hide/);
    expect(await visibleTops(page)).toBe(0);
    expect(await visibleBars(page)).toBe(0);
    await page.goto(`/c/${encodeURIComponent(data().dm)}`);
    await expect(page.locator("html")).toHaveClass(/arena-top-hide/);
    await page.locator(".chat .app-top [data-arena-logo]").first().click();
    await expect(page).toHaveURL(new RegExp(`^${SHELL}/`));
    await ctx.close();
  });
});
