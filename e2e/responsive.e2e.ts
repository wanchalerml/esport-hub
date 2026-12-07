/**
 * #esport-responsive: ทุกหน้าหลัก × ขนาดจอ × 6 ภาษา × 3 เบราว์เซอร์
 * ไม่มี scroll แนวนอน · ปุ่ม/ลิงก์ในแถบหัว/เมนู/ช่องพิมพ์ไม่ทับกัน · เป้าสัมผัส ≥44px · โครงตามขนาดจอ
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SIZES = {
  "320": { width: 320, height: 568 },
  "375": { width: 375, height: 812 },
  "430": { width: 430, height: 932 },
  fold: { width: 344, height: 882 },
  "ipad-portrait": { width: 820, height: 1180 },
  "ipad-landscape": { width: 1180, height: 820 },
  "1366": { width: 1366, height: 768 },
  "1920": { width: 1920, height: 1080 },
  "2560": { width: 2560, height: 1440 },
} as const;
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;
const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; channel: string | null; server: string };

async function check(page: Page, label: string, width: number) {
  await page.waitForLoadState("networkidle");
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
  for (const locale of LOCALES) {
    test.describe(`${size} ${locale}`, () => {
      test.use({ viewport });

      test("ไม่ล็อกอิน: / · /login · /help", async ({ page, context }) => {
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
        // แชท: แท็บเล็ต ≥768 มีรายการแชทข้างห้อง · ≥1440 มีแผงรายละเอียด
        await page.goto(room(d.dm));
        await page.waitForSelector(".composer textarea");
        await expect(page.locator(".room-list .chatrow").first()).toBeVisible({ visible: viewport.width >= 768 });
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
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: SIZES["1366"], storageState: `${STATE}/nok.json` });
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
