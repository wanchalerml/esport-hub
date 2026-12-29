/**
 * #esport-responsive: ทุกหน้าหลัก × ขนาดจอ × 6 ภาษา × 3 เบราว์เซอร์
 * ไม่มี scroll แนวนอน · ปุ่ม/ลิงก์ในแถบหัว/เมนู/ช่องพิมพ์ไม่ทับกัน · เป้าสัมผัส ≥44px · โครงตามขนาดจอ
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// #arena-responsive-chat: ชุดจอเดียวกับ DEV Super Apps (แผน v9 superapp-31)
const SIZES = {
  "320x568": { width: 320, height: 568 },
  "360x740": { width: 360, height: 740 },
  "375x667": { width: 375, height: 667 },
  "390x844": { width: 390, height: 844 },
  "412x915": { width: 412, height: 915 },
  "430x932": { width: 430, height: 932 },
  "844x390": { width: 844, height: 390 },
  "fold-280x653": { width: 280, height: 653 },
  "fold-717x512": { width: 717, height: 512 },
  "768x1024": { width: 768, height: 1024 },
  "820x1180": { width: 820, height: 1180 },
  "1024x768": { width: 1024, height: 768 },
  "1280x800": { width: 1280, height: 800 },
  "1440x900": { width: 1440, height: 900 },
  "1920x1080": { width: 1920, height: 1080 },
} as const;
/** สองช่อง (รายการ + ห้อง) = ตรงกับ TWO_PANE ใน src/lib/layout.ts */
const twoPane = (v: { width: number; height: number }) => v.width >= 1024 || (v.width >= 768 && v.width > v.height && v.height >= 500);
/** ข้อความ 6 ภาษาตรวจที่จอแคบสุด (ล้นง่ายสุด) + คอม · จออื่นตรวจ th/en */
const ALL_LOCALES_AT = new Set(["320x568", "fold-280x653", "360x740", "1024x768"]);
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;
const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; channel: string | null; server: string };

const track = (c: import("@playwright/test").BrowserContext) => {
  const m = new Map<unknown, string>(), t0 = Date.now(), done: string[] = [];
  c.on("request", (r) => void m.set(r, `${Date.now() - t0} ${r.resourceType()} ${r.url().slice(-90)}`));
  c.on("requestfinished", (r) => void (done.push(`${Date.now() - t0} fin ${r.url().slice(-70)}`), m.delete(r)));
  c.on("requestfailed", (r) => void (done.push(`${Date.now() - t0} FAIL ${r.url().slice(-70)} ${r.failure()?.errorText}`), m.delete(r)));
  return (why: string) => { console.log("HANG", why, Date.now() - t0); for (const v of m.values()) console.log("HPEND", v); for (const d of done.slice(-12)) console.log("HLAST", d); };
};
let dump: (w: string) => void = () => {};
async function check(page: Page, label: string, width: number) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(async () => {
    dump(`${label} ${page.url()}`);
    console.log("HSTATE", await Promise.race([page.evaluate(async () => JSON.stringify({ rs: document.readyState, vis: document.visibilityState, fonts: document.fonts.status, img: [...document.images].filter((i) => !i.complete).map((i) => i.src.slice(-60)), scripts: document.scripts.length, res: performance.getEntriesByType("resource").length, zero: (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((r) => !r.responseEnd).map((r) => r.name), css: [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].filter((l) => !l.sheet).map((l) => l.href), nav: (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.loadEventEnd, now: performance.now() })), new Promise((r) => setTimeout(() => r("evaluate ค้าง"), 5000))]));
  });
  const r = await page.evaluate((width) => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > window.innerWidth + 1) out.push(`hscroll ${doc.scrollWidth}>${window.innerWidth}`);
    const vis = (el: Element) => {
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      return s.visibility !== "hidden" && s.display !== "none" && b.width > 0 && b.height > 0;
    };
    // ปุ่ม/ลิงก์ในแถบเดียวกันห้ามทับกัน
    for (const bar of document.querySelectorAll(".app-top, .tabbar, .composer form, .call-actions, .install-banner")) {
      if (!vis(bar)) continue;
      const items = [...bar.querySelectorAll(":scope button, :scope a, :scope select, :scope textarea, :scope input")].filter(
        (el) => vis(el) && !el.closest(".menu-pop") && !el.parentElement?.closest("button, a"),
      );
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i].getBoundingClientRect();
          const b = items[j].getBoundingClientRect();
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (w > 2 && h > 2) out.push(`overlap ${items[i].outerHTML.slice(0, 60)} × ${items[j].outerHTML.slice(0, 60)}`);
        }
      // ไม่ล้นออกนอกจอ
      for (const el of items) {
        const b = el.getBoundingClientRect();
        if (b.right > window.innerWidth + 1 || b.left < -1) out.push(`offscreen ${el.outerHTML.slice(0, 60)}`);
      }
    }
    // เป้าสัมผัส ≥44px (ปุ่มไอคอน/แท็บ/ย้อนกลับ)
    for (const el of document.querySelectorAll(".ibtn:not(.sm), .tab, .back, .fab")) {
      if (!vis(el)) continue;
      // ขนาด layout จริง (ไม่นับ transform ตอนกด :active scale .94 ที่ยังเล่น transition อยู่)
      const h = el as HTMLElement;
      if (h.offsetWidth < 44 || h.offsetHeight < 44) out.push(`small ${el.className} ${h.offsetWidth}x${h.offsetHeight}`);
    }
    // ปุ่มไอคอนต้องมีชื่อ
    for (const el of document.querySelectorAll("button, a")) {
      if (!vis(el) || !el.querySelector("svg.icon") || (el.textContent ?? "").trim()) continue;
      if (!el.getAttribute("aria-label")) out.push(`nolabel ${el.outerHTML.slice(0, 60)}`);
    }
    // ช่องกรอก ≥16px (iOS ไม่ซูม) · ฟองข้อความ ≤ ~70% (จอแคบ 82%) ของห้อง · ช่องพิมพ์อยู่ในจอ
    for (const el of document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]), textarea, select")) {
      if (!vis(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) out.push(`input<16px ${fs} ${el.outerHTML.slice(0, 60)}`);
    }
    const msgs = document.querySelector(".msgs");
    if (msgs && vis(msgs)) {
      const cs = getComputedStyle(msgs);
      const inner = msgs.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const cap = inner * (window.innerWidth >= 600 ? 0.72 : 0.84);
      for (const b of document.querySelectorAll(".msg .body")) if (vis(b) && b.getBoundingClientRect().width > cap + 1) out.push(`bubble ${Math.round(b.getBoundingClientRect().width)}>${Math.round(cap)}`);
    }
    const comp = document.querySelector(".composer");
    if (comp && vis(comp) && comp.getBoundingClientRect().bottom > window.innerHeight + 1) out.push(`composer below fold ${comp.getBoundingClientRect().bottom}>${window.innerHeight}`);
    // โครงตามขนาดจอ
    const tabbar = document.querySelector(".tabbar");
    if (tabbar && vis(tabbar)) {
      const b = tabbar.getBoundingClientRect();
      const rail = b.height > b.width;
      if (width >= 1024 && !rail) out.push("nav should be left rail ≥1024");
      if (width < 1024 && rail) out.push("nav should be bottom bar <1024");
    }
    return out;
  }, width);
  expect(r, label).toEqual([]);
}

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const locale of ALL_LOCALES_AT.has(size) ? LOCALES : (["th", "en"] as const)) {
    test.describe(`${size} ${locale}`, () => {
      test.use({ viewport });

      test("ไม่ล็อกอิน: / · /login · /help", async ({ page, context }) => {
        dump = track(context);
        await context.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
        for (const path of ["/", "/login", "/help"]) {
          await page.goto(path);
          await check(page, path, viewport.width);
        }
      });

      test("onboarding", async ({ browser }) => {
        const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport, storageState: `${STATE}/new.json` });
        await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
        const page = await ctx.newPage();
        await page.goto("/onboarding");
        await check(page, "/onboarding", viewport.width);
        await ctx.close();
      });

      test("หน้าหลังล็อกอิน + ห้องแชท + ห้องเสียง + แอดมิน", async ({ browser }) => {
        const d = data();
        const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport, storageState: `${STATE}/nok.json` });
        await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
        const page = await ctx.newPage();
        const room = (r: string) => `/c/${encodeURIComponent(r)}`;
        const paths = ["/home", "/friends", "/friends/add", "/servers", `/s/${d.server}`, "/games", "/settings", "/settings/profile", "/settings/privacy", "/settings/notifications", "/settings/account", "/admin", room(d.dm), room(d.group)];
        for (const path of paths) {
          await page.goto(path);
          await check(page, path, viewport.width);
        }
        // แชท: สองช่อง (≥1024 หรือ ≥768 แนวนอน) มีรายการแชทข้างห้อง กว้าง 320–380 · ≥1440 มีแผงรายละเอียด
        await page.goto(room(d.dm));
        await page.waitForSelector(".composer textarea");
        await expect(page.locator(".room-list .chatrow").first()).toBeVisible({ visible: twoPane(viewport) });
        if (twoPane(viewport)) {
          const w = await page.locator(".room-list").evaluate((el) => el.getBoundingClientRect().width);
          expect(w, "list width").toBeGreaterThanOrEqual(319);
          expect(w, "list width").toBeLessThanOrEqual(381);
        }
        await expect(page.locator(".room-details")).toBeVisible({ visible: viewport.width >= 1440 });
        // Esc ปิดเมนู
        await page.locator(".chat header button[aria-expanded]").last().click();
        await expect(page.locator(".menu-pop")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.locator(".menu-pop")).toHaveCount(0);
        // ห้องเสียง (เปิดแผง ไม่เปิดไมค์)
        if (d.channel) {
          await page.goto(room(d.channel));
          await page.locator(".chat header button:has(svg[data-icon=volume-2])").click();
          await check(page, "voice", viewport.width);
        }
        await ctx.close();
      });
    });
  }
}

test("คีย์บอร์ด: Enter ส่ง · Shift+Enter ขึ้นบรรทัด (คอม)", async ({ browser }) => {
  const d = data();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: SIZES["1280x800"], storageState: `${STATE}/nok.json` });
  const page = await ctx.newPage();
  await page.goto(`/c/${encodeURIComponent(d.group)}`);
  const box = page.locator(".composer textarea");
  await box.click();
  const t = `line1-${Date.now()}`;
  await box.type(t);
  await page.keyboard.press("Shift+Enter");
  await box.type("line2");
  await expect(box).toHaveValue(`${t}\nline2`);
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(page.locator(".bubble", { hasText: t })).toBeVisible();
  await ctx.close();
});
