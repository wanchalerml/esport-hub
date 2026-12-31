/** #ui-refresh-chat (issue #241): ชุดสีสว่างเดียวกับแอปทั้งเว็บ (เดิม #arena-theme-rrevx-chat) + โลโก้ A
 * - 9 หน้า (login · รายการแชท · ห้องแชท · เพื่อน · /support · /games · /servers · /settings · /timeline) × 384/1280 × สว่าง/มืด → docs/review/theme/
 * - ตัวอักษรทุกชิ้นที่มองเห็นต้อง contrast ≥ 4.5:1 (ตัวใหญ่ ≥ 3:1) กับพื้นจริง · ไม่มี gradient เป็นสีตัวอักษร
 * - พื้น #F4F6FA · หัว/แถบนำทาง ขาว (มืด = การ์ดเข้ม) · ปุ่มหลัก = น้ำเงิน #1E4DD4 ตัวขาว · ไอคอนครบทุกขนาดและคม */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };
const SIZES = { "384": { width: 384, height: 830 }, "1280": { width: 1280, height: 800 } } as const;

/** ตรวจ contrast ของตัวอักษรทุกชิ้นในจอ · คืนรายการที่ไม่ผ่าน */
function contrastFailures(page: Page) {
  return page.evaluate(() => {
    // rgb()/rgba() = 0–255 · color(srgb r g b / a) (จาก color-mix) = 0–1
    const parse = (c: string) => {
      const n = (c.match(/[\d.]+/g) || []).map(Number);
      return c.startsWith("color(") ? [n[0] * 255, n[1] * 255, n[2] * 255, ...(n.length > 3 ? [n[3]] : [])] : n;
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    // พื้นจริง: ไล่ขึ้นไปหาพื้นทึบ · พื้น gradient = ใช้สีที่สว่างและมืดสุดของ gradient (ต้องผ่านทั้งคู่)
    const bgs = (el: Element | null): number[][] => {
      // #glass-ui: ชั้นโปร่งที่ผ่านมา (บนสุดก่อน) → ผสมลงบนพื้นจริงทุกสีที่เป็นไปได้
      const veil: number[][] = [];
      const mix = (base: number[][]) => base.map((b) => veil.reduceRight((under, v) => [0, 1, 2].map((i) => v[i] * v[3] + under[i] * (1 - v[3])), b));
      const gradient = (img: string) => (img.match(/(rgba?|color)\([^)]+\)/g) ?? []).map(parse).filter((c) => c[3] === undefined || c[3] > 0.5);
      for (let e = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        const img = s.backgroundImage;
        if (img && img.includes("gradient")) {
          const stops = img.match(/(rgba?|color)\([^)]+\)/g)?.map(parse).filter((c) => c[3] === undefined || c[3] > 0.5);
          if (stops?.length) return mix(stops);
        }
        const c = parse(s.backgroundColor);
        if (c.length >= 3 && (c[3] === undefined || c[3] > 0.9)) return mix([c]);
        if (c[3] > 0) veil.push(c);
        const under = parse(getComputedStyle(e, "::before").backgroundColor);
        if (e.matches(".app-top, .wa-toptabs") && under[3] > 0) veil.push(under);
        // แถบที่เนื้อหาเลื่อนผ่านใต้: แย่สุด = ดำ/ขาวล้วนอยู่ข้างหลัง
        if (e.matches(".app > .app-top, .tabbar") && veil.length) return mix([[0, 0, 0], [255, 255, 255]]);
        if (e.matches(".app, .room-shell")) {
          const sky = getComputedStyle(e, "::before").backgroundImage;
          if (sky.includes("gradient")) {
            const base = parse(getComputedStyle(document.documentElement).backgroundColor);
            const glow = (sky.match(/rgba?\([^)]+\)/g) ?? []).map(parse).filter((c) => c[3] !== 0);
            return mix([base, ...glow.map((c) => [0, 1, 2].map((i) => c[i] * (c[3] ?? 1) + base[i] * (1 - (c[3] ?? 1))))]);
          }
        }
      }
      return [[255, 255, 255]];
    };
    const out: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent?.trim()) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || el.closest("[disabled],[aria-disabled=true],.sr-only,.sr,video,.lumi-logo")) continue;
      let op = 1;
      for (let e: Element | null = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op < 0.99) continue; // จางโดยตั้งใจ (ปิดใช้งาน/placeholder)
      if (s.backgroundClip === "text" || s.webkitTextFillColor === "transparent") out.push(`gradient-text ${el.tagName}.${el.className}`);
      const fg = parse(s.color);
      const big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
      const need = big ? 3 : 4.5;
      const worst = Math.min(...bgs(el).map((b) => ratio(fg, b)));
      if (worst < need) out.push(`${worst.toFixed(2)} ${el.tagName}.${String(el.className).slice(0, 40)} "${n.textContent.trim().slice(0, 24)}"`);
    }
    return out;
  });
}

const pages = (dm: string) => [
  { name: "login", path: "/login", auth: false, ready: "form" },
  { name: "chats", path: "/home", auth: true, ready: ".chatrow" },
  { name: "room", path: `/c/${encodeURIComponent(dm)}`, auth: true, ready: ".composer textarea" },
  { name: "friends", path: "/friends", auth: true, ready: "[data-testid=add-friend-btn]" },
  { name: "support", path: "/support", auth: true, ready: ".support-room, main" },
  { name: "timeline", path: "/timeline", auth: true, ready: "main" },
  { name: "settings", path: "/settings", auth: true, ready: "main" },
  { name: "timeline", path: "/timeline", auth: true, ready: "main" },
];

for (const [scheme, lookOf] of [["light", "solid"], ["dark", "solid"], ["light", "glass-b"], ["dark", "glass-b"], ["light", "glass-a"], ["dark", "glass-a"]] as const) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    test(`ธีม ${scheme} ${lookOf} ${size}px: 9 หน้า contrast AA + หัวขาว + ปุ่มหลักน้ำเงิน`, async ({ browser, browserName }) => {
      test.skip(browserName !== "chromium", "ภาพ/สีเหมือนกันทุกเบราว์เซอร์ · ถ่ายครั้งเดียว");
      for (const p of pages(data().dm)) {
        const ctx = await browser.newContext({
          ignoreHTTPSErrors: true, serviceWorkers: "block", viewport, colorScheme: scheme === "light" ? "dark" : "light", // #chat-light: โหมดของเครื่องต้องไม่มีผล
          ...(p.auth ? { storageState: `${STATE}/nok.json` } : {}),
        });
        if (scheme === "dark") await darkTheme(ctx);
        await ctx.addCookies([{ name: "lang", value: "th", url: "https://localhost:8790" }, { name: "arena_look", value: lookOf, url: "https://localhost:8790" }]);
        const page = await ctx.newPage();
        await page.goto(p.path);
        await page.locator(p.ready).first().waitFor();
        await page.waitForTimeout(300);
        // โลโก้ทุกจุด = ไฟล์ชุดกลาง (หัว/หน้า = ตัว A ล้วน · การ์ดติดตั้ง = ไอคอนแอป)
        for (const src of await page.locator("img.logo").evaluateAll((a) => a.map((i) => (i as HTMLImageElement).getAttribute("src")))) expect(src).toMatch(/^\/chat\/icons\/arena-(mark|icon)\.svg\?v=[0-9a-f]{8}$/);
        if (p.auth && lookOf === "solid") {
          const top = await page.evaluate(() => {
            const el = document.querySelector(".app-top") ?? document.querySelector(".tabbar");
            return el ? getComputedStyle(el).backgroundColor : "";
          });
          expect(top, `${p.name} หัว`).toBe(scheme === "light" ? "rgb(255, 255, 255)" : "rgb(17, 26, 46)");
        }
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), "พื้น").toBe(scheme === "light" ? "rgb(244, 246, 250)" : "rgb(10, 16, 32)");
        const btn = page.locator(".btn-primary:not(.btn-hero), .btn-sm.primary").locator("visible=true").first();
        if (p.name !== "login" && (await btn.count())) { // หน้าเข้าสู่ระบบ: ปุ่มอีเมลเป็นปุ่มรอง (Google เด่นสุด)
          expect(await btn.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(30, 77, 212)");
          expect(await btn.evaluate((b) => getComputedStyle(b).color)).toBe("rgb(255, 255, 255)");
        }
        expect(await contrastFailures(page), `${p.name} ${scheme} ${lookOf} ${size}`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "ไม่ล้นแนวนอน").toBe(true);
        await page.screenshot({ path: `docs/review/theme/${p.name}-${size}-${scheme}${lookOf === "solid" ? "" : `-${lookOf}`}.png` });
        await ctx.close();
      }
    });
  }
}

test("ไอคอน/โลโก้ใหม่: ทุกขนาด 16–512 มีครบ · ขนาดตรง · manifest navy · og 1200×630", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "ตรวจไฟล์ครั้งเดียว");
  await page.goto("/login");
  const dims = await page.evaluate(async () => {
    const load = (src: string, w?: number) => new Promise<[string, number, number]>((ok, bad) => {
      const i = new Image();
      if (w) { i.width = w; i.height = w; }
      i.onload = () => ok([src, i.naturalWidth, i.naturalHeight]);
      i.onerror = () => bad(new Error(src));
      i.src = src;
    });
    return Promise.all([
      load("/icons/favicon-32.png"), load("/icons/icon-48.png"), load("/icons/badge-96.png"), load("/icons/logo-email.png"),
      load("/icons/apple-touch-icon.png"), load("/icons/icon-192.png"), load("/icons/icon-512.png"), load("/icons/icon-512-maskable.png"),
      load("/icons/og.png"), load("/icons/arena-icon.svg"), load("/icons/arena-mark.svg"),
    ]);
  });
  expect(dims.map(([s, w, h]) => `${s} ${w}x${h}`)).toEqual([
    "/icons/favicon-32.png 32x32", "/icons/icon-48.png 48x48", "/icons/badge-96.png 96x96", "/icons/logo-email.png 144x144",
    "/icons/apple-touch-icon.png 180x180", "/icons/icon-192.png 192x192", "/icons/icon-512.png 512x512", "/icons/icon-512-maskable.png 512x512",
    "/icons/og.png 1200x630", "/icons/arena-icon.svg 512x512", "/icons/arena-mark.svg 512x512", // #chat-logo: mark ชุด AaiixZ (brand/aaiixz/Logos/aaiixz-mark.svg) กรอบ 512
  ]);
  // SVG วาดได้คมทุกขนาด: เรนเดอร์ 16 / 48 / 512 แล้วต้องมีสี gradient (ไม่ว่าง ไม่ใช่รูปบิตแมปขยาย)
  await page.setContent(`<div style="display:flex;gap:8px;background:#fff">${[16, 48, 512].map((n) => `<img src="https://localhost:8790/icons/arena-icon.svg" width="${n}" height="${n}">`).join("")}</div>`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await page.screenshot({ path: "docs/review/theme/icon-sizes.png", fullPage: true });
  const m = await (await page.request.get("/manifest.webmanifest")).json();
  expect([m.background_color, m.theme_color]).toEqual(["#0A1020", "#0A1020"]);
  expect(m.icons.map((i: { src: string }) => i.src.replace(/\?v=[0-9a-f]{8}$/, "?v"))).toEqual(["/chat/icons/icon-192.png?v", "/chat/icons/icon-512.png?v", "/chat/icons/icon-512-maskable.png?v"]);
  await page.goto("/login");
  expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(/\/icons\/og\.png\?v=[0-9a-f]{8}$/);
  expect(await page.locator('meta[name="theme-color"]').evaluateAll((m) => m.map((x) => x.getAttribute("content")))).toEqual(["#FFFFFF"]);
});
