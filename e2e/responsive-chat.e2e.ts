/**
 * #arena-responsive-chat (แผน v9 superapp-31): เลย์เอาต์แชทตามจอ + สัญญา nav.js v3 + ตัวอักษร 200% + standalone + จอโทรแนวนอน
 * (ตารางทุกหน้า × ทุกจอ × ภาษา อยู่ใน responsive.e2e.ts)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const BASE = "https://localhost:8790";
const SHELL = "https://app.aaiixz.com";
const STATE = ".e2e/state";
const SHOTS = "docs/review/responsive-chat/after";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; rcDm: string };
const room = (r: string) => `/c/${encodeURIComponent(r)}`;

/** nav.js v3 ตัวจริง (superapp #27): ARENA_NAV_JS (global-setup ดึงครั้งเดียวต่อรอบ · #e2e-timing-fix) · ไม่มี = null */
let realNav: string | null | undefined;
async function loadRealNav() {
  if (realNav !== undefined) return realNav;
  try {
    realNav = process.env.ARENA_NAV_JS
      ? readFileSync(process.env.ARENA_NAV_JS, "utf8")
      : await fetch(process.env.ARENA_NAV_URL ?? "https://app.aaiixz.com/_shell/nav.js", { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.text() : null));
  } catch {
    realNav = null;
  }
  if (realNav && !/arena-nav-rail/.test(realNav)) realNav = null; // ยังไม่ใช่ v3
  return realNav;
}
async function open(browser: Browser, width: number, height: number, who = "nok", nav: string | null = null) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height }, storageState: `${STATE}/${who}.json` });
  // nav = null → 404 = โหลด stub ของเรา (ทำตามสัญญา v3) · มีไฟล์ = nav.js ตัวจริง
  await ctx.route(`${SHELL}/**`, (r) =>
    new URL(r.request().url()).pathname === "/_shell/nav.js"
      ? r.fulfill(nav ? { contentType: "application/javascript", body: nav } : { status: 404, body: "" })
      : new URL(r.request().url()).pathname === "/_shell/nav-early.css"
        ? r.fulfill({ status: 404, body: "" })
        : r.fulfill({ contentType: "text/html", body: "<!doctype html><title>shell</title>" }),
  );
  return { ctx, page: await ctx.newPage() };
}
const rect = (p: Page, sel: string) => p.locator(sel).first().evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

test.describe("Super Apps (สัญญา nav.js v3)", () => {
  test("≥1024 = แถบซ้าย (rail) · แชทสองช่องเริ่มหลัง rail · ห้องไม่ซ่อนแถบ · ช่องพิมพ์อยู่ในจอ", async ({ browser, browserName }) => {
    for (const [w, h] of [[1024, 768], [1440, 900]]) {
      const { ctx, page } = await open(browser, w, h);
      await page.goto("/home?app=superapp");
      const html = page.locator("html");
      await expect(html).toHaveClass(/arena-nav-rail/);
      const nav = await rect(page, "#arena-nav");
      expect(nav.left).toBe(0);
      expect(nav.width).toBe(96);
      expect(nav.height).toBeGreaterThan(nav.width);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--arena-nav-h").trim())).toBe("0px");
      // nav.js/stub ตั้ง rail หลัง hydrate → รอเฟรมถัดไปให้ layout ตาม (ไม่ใช่ค้าง)
      await expect.poll(async () => (await rect(page, ".split")).left, { timeout: 2000 }).toBeGreaterThanOrEqual(96);
      await expect(html).toHaveAttribute("data-arena-rail-aware", "");
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/superapp-home-${w}x${h}-${browserName}.png` });

      await page.goto(room(data().dm));
      await page.waitForSelector(".composer textarea");
      await expect(html).not.toHaveClass(/arena-nav-hide/); // สองช่อง = คง rail + หัว shell
      await expect(page.locator("#arena-nav")).toBeVisible();
      const list = await rect(page, ".room-list");
      expect(list.left).toBeGreaterThanOrEqual(96);
      expect(list.width).toBeGreaterThanOrEqual(319);
      expect(list.width).toBeLessThanOrEqual(381);
      expect((await rect(page, "#arena-top")).bottom).toBeLessThanOrEqual((await rect(page, ".chat")).top + 0.5);
      expect((await rect(page, ".composer")).bottom).toBeLessThanOrEqual(h + 1);
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/superapp-room-${w}x${h}-${browserName}.png` });
      await ctx.close();
    }
  });

  test("600–1023 = แถบล่างกลางจอ ≤560 · แท็บเล็ตแนวตั้งหน้าเดียว · มือถือในห้องซ่อนแถบ+หัว", async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, 820, 1180);
    await page.goto("/home?app=superapp");
    const nav = await rect(page, "#arena-nav");
    expect(nav.width).toBeLessThanOrEqual(560);
    expect(Math.abs(nav.left + nav.width / 2 - 410)).toBeLessThanOrEqual(1);
    await expect(page.locator("html")).not.toHaveClass(/arena-nav-rail/);
    await page.goto(room(data().dm));
    await page.waitForSelector(".composer textarea");
    await expect(page.locator(".room-list")).toBeHidden(); // แนวตั้ง = หน้าเดียว
    await expect(page.locator("html")).toHaveClass(/arena-nav-hide/);
    await page.screenshot({ path: `${SHOTS}/superapp-room-820x1180-${browserName}.png` });
    await ctx.close();

    const m = await open(browser, 390, 844);
    await m.page.goto("/home?app=superapp");
    await m.page.goto(room(data().dm));
    await m.page.waitForSelector(".composer textarea");
    await expect(m.page.locator("html")).toHaveClass(/arena-nav-hide/);
    await expect(m.page.locator("#arena-nav")).toBeHidden();
    expect((await rect(m.page, ".composer")).bottom).toBeLessThanOrEqual(845);
    await m.ctx.close();
  });
});

test("ห้อง (มือถือ) โหลดตรง: class ซ่อนแถบ+หัว shell มีอยู่ก่อน nav.js ทำงาน (ไม่รอ hydrate ของหน้าห้อง · #97 webkit)", async ({ browser }) => {
  // nav.js จำลอง: จดว่าตอนสคริปต์รัน <html> มี class ซ่อนแล้วหรือยัง (จังหวะจริงที่ nav.js ตัวจริงใช้ตัดสินว่าจะจองหัว 56px)
  const probe = `window.__navSaw={nav:document.documentElement.classList.contains("arena-nav-hide"),top:document.documentElement.classList.contains("arena-top-hide"),room:document.documentElement.hasAttribute("data-arena-room")};`;
  for (const path of [room(data().dm), "/support"]) {
    const { ctx, page } = await open(browser, 390, 844, "nok", probe);
    await page.goto("/home?app=superapp");
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __navSaw?: unknown }).__navSaw ?? null), { timeout: 10_000 }).toEqual({ nav: true, top: true, room: true });
    await ctx.close();
  }
});

test("nav.js v3 ตัวจริง: rail 96 ชั้นเดียว (ไม่เว้นซ้อน) · สองช่องหลัง rail · มือถือในห้องซ่อนแถบ", async ({ browser, browserName }) => {
  const nav = await loadRealNav();
  test.skip(!nav, "ไม่มี nav.js v3 ตัวจริง (ตั้ง ARENA_NAV_JS หรือเน็ตถึง preview ของ shell)");
  for (const [w, h] of [[1280, 800], [1024, 768], [820, 1180], [390, 844]] as const) {
    const { ctx, page } = await open(browser, w, h, "nok", nav);
    await page.goto("/home?app=superapp");
    const html = page.locator("html");
    await expect(html).toHaveClass(/has-arena-nav/);
    await page.waitForTimeout(900);
    expect(await page.locator('script[src*="arena-nav-stub"]').count()).toBe(0);
    const rail = w >= 1024;
    await expect(html).toHaveClass(rail ? /arena-nav-rail/ : /^(?!.*arena-nav-rail)/);
    const bar = await rect(page, "#arena-nav");
    if (rail) expect((await rect(page, ".split")).left).toBeCloseTo(bar.right, 0); // ไม่เว้นซ้อน (body ของเรา + ของ nav.js)
    else if (w >= 600) expect(bar.width).toBeLessThanOrEqual(560);
    expect(await noHScroll(page)).toBe(true);
    await page.goto(room(data().dm));
    await page.waitForSelector(".composer textarea");
    if (rail) {
      await expect(page.locator("#arena-nav")).toBeVisible();
      expect((await rect(page, ".room-list")).left).toBeCloseTo(bar.right, 0);
    } else await expect(page.locator("#arena-nav")).toBeHidden();
    expect((await rect(page, ".composer")).bottom).toBeLessThanOrEqual(h + 1);
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/real-v3-room-${w}x${h}-${browserName}.png` });
    await ctx.close();
  }
});

test("arena.aaiixz.com เดี่ยว: เลย์เอาต์เดียวกัน (สองช่อง ≥1024 · แนวนอน 1024×768 · มือถือแนวนอนหน้าเดียว)", async ({ browser, browserName }) => {
  for (const [w, h, two] of [[1024, 768, true], [844, 390, false], [717, 512, false], [768, 1024, false], [1180, 820, true]] as const) {
    const { ctx, page } = await open(browser, w, h);
    await page.goto(room(data().dm));
    await page.waitForSelector(".composer textarea");
    await expect(page.locator(".room-list")).toBeVisible({ visible: two });
    expect((await rect(page, ".composer")).bottom).toBeLessThanOrEqual(h + 1);
    expect(await noHScroll(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/web-room-${w}x${h}-${browserName}.png` });
    await ctx.close();
  }
});

test("ตัวอักษร 200% (ตั้งค่าตัวอักษรใหญ่ของเครื่อง): ไม่เลื่อนแนวนอน · ช่องพิมพ์อยู่ในจอ", async ({ browser, browserName }) => {
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    const { ctx, page } = await open(browser, w, h);
    await ctx.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "html{font-size:200%!important}"; document.head.appendChild(s); }));
    for (const path of ["/home", room(data().dm), "/settings", "/friends"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await noHScroll(page), `${w} ${path}`).toBe(true);
    }
    await page.goto(room(data().dm));
    await page.waitForSelector(".composer textarea");
    expect((await rect(page, ".composer")).bottom).toBeLessThanOrEqual(h + 1);
    await page.screenshot({ path: `${SHOTS}/text200-${w}x${h}-${browserName}.png` });
    await ctx.close();
  }
});

test("standalone (แอปติดตั้ง): ห้องแชทเต็มจอ ช่องพิมพ์อยู่ในจอ", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "จำลอง display-mode ได้เฉพาะ Chromium (CDP)");
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    const { ctx, page } = await open(browser, w, h);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "display-mode", value: "standalone" }] });
    await page.goto(room(data().dm));
    await page.waitForSelector(".composer textarea");
    test.skip(!(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)), "Chromium รุ่นนี้จำลอง display-mode ไม่ได้");
    expect((await rect(page, ".composer")).bottom).toBeLessThanOrEqual(h + 1);
    expect(await noHScroll(page)).toBe(true);
    await ctx.close();
  }
});

test.describe("จอโทร: พอดีทุกจอ · แนวนอนได้", () => {
  // คู่เดียวกันโทรในห้องเดียวกัน → ทีละข้อ (รันขนาน = สายชนกันเอง ปุ่มหาย)
  test.describe.configure({ mode: "default" });
  let media: Browser;
  test.beforeAll(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "กล้อง/ไมค์จำลอง — Chromium");
    media = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  });
  test.afterAll(async () => media?.close());
  for (const [w, h] of [[844, 390], [280, 653], [390, 844], [1920, 1080], [1024, 768]] as const) {
    test(`${w}×${h}: ปุ่ม ≥44 อยู่ในจอ · ชื่อ/สถานะไม่ทับปุ่ม`, async () => {
      const ctx: BrowserContext = await media.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/rc1.json`, permissions: ["camera", "microphone"] });
      const page = await ctx.newPage();
      await page.goto(`${BASE}${room(data().rcDm)}`);
      await page.waitForSelector(".composer textarea");
      await page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
      const ov = page.locator(".call-overlay");
      await expect(ov).toBeVisible();
      await expect(ov.locator(".call-actions button").first()).toBeVisible();
      const boxes = await ov.locator(".call-actions button").evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON() as DOMRect));
      for (const b of boxes) {
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(w + 1);
        expect(b.bottom).toBeLessThanOrEqual(h + 1);
      }
      const center = await rect(page, ".call-overlay .call-center");
      const top = Math.min(...boxes.map((b) => b.top));
      expect(center.bottom, "ชื่อ/รูปไม่ทับปุ่ม").toBeLessThanOrEqual(top + 1);
      const status = await page.locator(".call-overlay .call-status").first().evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect).catch(() => null);
      if (status && status.height) expect(center.bottom, "ชื่อไม่ทับสถานะ").toBeLessThanOrEqual(status.top + 1);
      expect(await noHScroll(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/call-${w}x${h}.png` });
      await ov.locator(".call-btn.end").click();
      await ctx.close();
    });
  }
});

// #responsive-fix-chat (superapp-dev-24): หัว shell 56px จองไว้ตั้งแต่เฟรมแรก → ไม่กระโดดเมื่อ nav.js มาทีหลัง · เป้ากด ≥ 44px
test("ไม่ล็อกอิน Super Apps 320: CLS ≤ 0.1 · ตัวเลือกภาษา/ลิงก์คู่มือ ≥ 44px", async ({ browser }) => {
  for (const path of ["/help", "/privacy", "/terms", "/guidelines"]) { // /login = SSO ของ shell ในโหมดนี้
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 320, height: 568 } });
    await ctx.route(`${SHELL}/**`, (r) => r.fulfill({ status: 404, body: "" }));
    await ctx.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    const page = await ctx.newPage();
    await page.goto(`/chat${path}?app=superapp`);
    await expect(page.locator("html")).toHaveClass(/has-arena-top/);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls), path).toBeLessThanOrEqual(0.1);
    if (path === "/help") {
      for (const a of await page.locator("ol.guide-toc a").all()) {
        const r = (await a.boundingBox())!;
        expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
      }
    }
    await ctx.close();
  }
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto("/chat/help");
  expect((await page.locator("header.top .lang select").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await ctx.close();
});

// #nav-early-css (superapp-dev-25 · สัญญา §3d): โหมด Super Apps ใส่ <link> /_shell/nav-early.css ใน <head> · โหมดเว็บปกติไม่ใส่
test("nav-early.css ของ shell: มีใน head เฉพาะโหมด Super Apps และตัวแปรใช้ได้ก่อน nav.js", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 320, height: 568 } });
  await ctx.route(`${SHELL}/**`, (r) =>
    new URL(r.request().url()).pathname === "/_shell/nav-early.css"
      ? r.fulfill({ contentType: "text/css", headers: { "access-control-allow-origin": "*" }, body: ":root{--arena-early-probe:7px}" })
      : r.fulfill({ status: 404, body: "" }),
  );
  const page = await ctx.newPage();
  await page.goto("/chat/help?app=superapp");
  await expect(page.locator(`head link[rel=stylesheet][href="${SHELL}/_shell/nav-early.css"]`)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--arena-early-probe").trim())).toBe("7px");
  await page.goto("/chat/help?app=web");
  await expect(page.locator("link[data-arena-early]")).toHaveCount(0);
  await ctx.close();
});
