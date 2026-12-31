/** #tokens-css: แชทโหลด https://app.aaiixz.com/_shell/tokens.css (สีกลาง --arena-*) แล้วใช้ var(--arena-x, ค่าเดิม)
 * - หน้าตาต้องเท่าเดิม: เปิดหน้าเดียวกัน 2 แบบ (ไฟล์โหลดได้ = ค่าจาก scripts/arena-tokens.json · ไฟล์โหลดไม่ขึ้น = fallback)
 *   แล้วเทียบสีที่คำนวณจริงของทุก element ต้องตรงกัน · ภาพ ก่อน (off) / หลัง (on) → docs/review/tokens-css/
 * - ไฟล์ tokens ถูกจำลองด้วย page.route (ไม่พึ่งเน็ตจริง) */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/tokens-css";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };
const TOKENS = (JSON.parse(readFileSync("scripts/arena-tokens.json", "utf8")) as { tokens: Record<string, string> }).tokens;
const TOKENS_CSS = `:root {\n${Object.entries(TOKENS)
  .map(([k, v]) => `  ${k}: ${v};`)
  .join("\n")}\n}\n`;

const pages = (dm: string) => [
  { name: "login", path: "/login", auth: false, ready: "form" },
  { name: "chats", path: "/home", auth: true, ready: ".chatrow" },
  { name: "room", path: `/c/${encodeURIComponent(dm)}`, auth: true, ready: ".composer textarea" },
  { name: "support", path: "/support", auth: true, ready: "main" },
  { name: "superapp", path: "/home?app=superapp", auth: true, ready: ".chatrow" },
];

/** ใน evaluate เดียว (DOM ไม่เปลี่ยนระหว่างอ่าน): อ่านสีทุก element → ถอด <link> tokens.css → อ่านอีกรอบ → ใส่คืน
 *  คืนรายการ element ที่สีต่างกัน + ค่าตัวแปร --arena-navy ตอนมี/ไม่มีไฟล์ */
const compare = (page: Page) =>
  page.evaluate(() => {
    const keys = ["color", "backgroundColor", "backgroundImage", "borderTopColor", "borderBottomColor", "outlineColor", "fill", "stroke", "boxShadow", "accentColor"] as const;
    const els = [...document.querySelectorAll("body *")];
    const read = () => els.map((e) => {
      const s = getComputedStyle(e);
      return keys.map((k) => s[k]).join(" | ");
    });
    const navy = () => getComputedStyle(document.documentElement).getPropertyValue("--arena-navy").trim();
    const link = document.querySelector('link[rel="stylesheet"][href$="/_shell/tokens.css"]')!;
    const on = read();
    const navyOn = navy();
    const parent = link.parentNode!;
    const next = link.nextSibling;
    link.remove();
    const off = read();
    const navyOff = navy();
    parent.insertBefore(link, next);
    const diff = els.flatMap((e, i) => (on[i] === off[i] ? [] : [`${e.tagName}.${String(e.getAttribute("class") ?? "").slice(0, 60)}\n  on : ${on[i]}\n  off: ${off[i]}`]));
    return { count: els.length, navyOn, navyOff, diff };
  });

async function open(browser: Browser, p: ReturnType<typeof pages>[number], viewport: { width: number; height: number }, scheme: "light" | "dark", tokens: boolean) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport,
    reducedMotion: "reduce",
    ...(p.auth ? { storageState: `${STATE}/nok.json` } : {}),
  });
  if (scheme === "dark") await darkTheme(ctx);
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.route("**/_shell/tokens.css", (r) => (tokens ? r.fulfill({ status: 200, contentType: "text/css", headers: { "access-control-allow-origin": "*" }, body: TOKENS_CSS }) : r.abort()));
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat${p.path}`);
  await page.locator(p.ready).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}

for (const scheme of ["light", "dark"] as const) {
  for (const [size, viewport] of Object.entries({ "384": { width: 384, height: 830 }, "1280": { width: 1280, height: 800 } })) {
    test(`#tokens-css ${scheme} ${size}px: มี/ไม่มี tokens.css สีเท่ากันทุก element`, async ({ browser, browserName }) => {
      test.skip(browserName !== "chromium", "สีเหมือนกันทุกเบราว์เซอร์ · ตรวจครั้งเดียว");
      mkdirSync(SHOTS, { recursive: true });
      for (const p of pages(data().dm)) {
        const { ctx, page } = await open(browser, p, viewport, scheme, true);
        const r = await compare(page);
        expect(r.navyOn, "ไฟล์โหลดได้ = มีตัวแปร").toBe(TOKENS["--arena-navy"]);
        expect(r.navyOff, "ถอดไฟล์ = ไม่มีตัวแปร (ใช้ fallback)").toBe("");
        expect(r.count, p.name).toBeGreaterThan(20);
        expect(r.diff, `${p.name} ${scheme} ${size}`).toEqual([]);
        // ภาพ: หลัง = มีไฟล์ · ก่อน = ไม่มีไฟล์ (ค่าเดิมก่อน PR นี้)
        await page.screenshot({ path: `${SHOTS}/${p.name}-${size}-${scheme}-after.png` });
        await page.evaluate(() => document.querySelector('link[rel="stylesheet"][href$="/_shell/tokens.css"]')?.remove());
        await page.screenshot({ path: `${SHOTS}/${p.name}-${size}-${scheme}-before.png` });
        await ctx.close();
      }
    });
  }
}

test("#tokens-css: ไฟล์ shell โหลดไม่ขึ้น → หน้ายังขึ้นปกติ สีเดิม (fallback)", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ตรวจครั้งเดียว");
  const { ctx, page } = await open(browser, pages(data().dm)[1], { width: 384, height: 830 }, "light", false);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--arena-navy").trim())).toBe("");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--navy").trim())).toMatch(/#0A1020/i);
  await ctx.close();
});

test("#tokens-css: <link> tokens.css อยู่ใน <head> · CSP style-src อนุญาต origin ของ shell", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "ตรวจครั้งเดียว");
  const res = await page.goto(`${BASE}/chat/login`);
  expect(await page.locator('head link[rel="stylesheet"][href="https://app.aaiixz.com/_shell/tokens.css"]').count()).toBe(1);
  expect(res!.headers()["content-security-policy"]).toMatch(/style-src [^;]*https:\/\/app\.aaiixz\.com/);
});
