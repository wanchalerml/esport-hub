/**
 * #timeline-open (issue #239): เปิดไทม์ไลน์ด้วยค่าจริงใน wrangler.jsonc (ไม่ใช้ --var) · ทางเข้า = ปุ่มในเมนูหลัก (#chat-simple) · ฟีดว่างชวนโพสต์แรก
 * จอ 320/360/390 × ตัวหนังสือ 100/200% × 6 ภาษา: ไม่ล้น ไม่ตัดคำ ปุ่มแตะ ≥ 44px
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const SHOTS = "docs/review/timeline-open";
mkdirSync(SHOTS, { recursive: true });
const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
const open = async (b: Browser, state: string, path: string, opt = {}) => {
  const p = await (await b.newContext({ storageState: `.e2e/state/${state}.json`, viewport: { width: 360, height: 800 }, ...opt })).newPage();
  await p.goto(path);
  return p;
};
const lang = (p: Page, value: string) => p.context().addCookies([{ name: "lang", value, domain: "localhost", path: "/", secure: true, sameSite: "Lax" }]);

test("สวิตช์มาจาก wrangler.jsonc จริง · ปุ่มในเมนูพาไปไทม์ไลน์ · ไม่มีการ์ด/แถบทางเข้าในหน้าแชทและเพื่อนแล้ว", async ({ browser }, info) => {
  expect(readFileSync("playwright.config.ts", "utf8")).not.toContain("TIMELINE_ENABLED");
  const p = await open(browser, `tl-${info.project.name}`, "/chat/friends");
  for (const path of ["/chat/friends", "/chat/home"]) {
    await p.goto(path);
    await expect(p.locator(path.endsWith("home") ? "input.search" : '[data-testid="add-friend-btn"]').first()).toBeVisible();
    await expect(p.locator('main a[href$="/timeline"]')).toHaveCount(0);
  }
  await expect(p.locator(".tabbar")).toHaveCount(1); // โครงระหว่างโหลดมีแถบของตัวเอง → รอหน้าจริงแทนที่
  await p.locator(".tabbar .tab-timeline").click();
  await expect(p.getByTestId("timeline")).toBeVisible();
  await expect(p.locator('.tabbar a[aria-current="page"]')).toHaveAttribute("href", /\/timeline$/);
});

test("ฟีดว่าง = ชวนโพสต์แรกและชวนเพื่อน", async ({ browser }) => {
  const p = await open(browser, "n1", "/chat/timeline");
  await expect(p.getByTestId("tl-invite")).toHaveAttribute("href", /\/friends\/add$/);
  await p.getByTestId("tl-first").click();
  await expect(p.getByTestId("post-body")).toBeVisible();
});

for (const l of LANGS)
  test(`ไม่ล้น ${l}: 320/360/390 × 100/200%`, async ({ browser }, info) => {
    const p = await open(browser, "n1", "/chat/timeline");
    const f = await open(browser, `tl-${info.project.name}`, "/chat/timeline/new");
    await f.evaluate(async (id) => {
      const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)![1]);
      await fetch("/chat/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ id, body: "ใครว่างคืนนี้", audience: "friends" }) });
    }, crypto.randomUUID());
    for (const [pg, path, wait] of [[p, "/chat/timeline", ".tl-empty"], [f, "/chat/timeline", "[data-testid=post]"], [f, "/chat/timeline/new", ".tl-send"]] as const) {
      await lang(pg, l);
      await pg.goto(path);
      await expect(pg.locator(wait).first()).toBeVisible();
      for (const width of [320, 360, 390]) for (const font of [100, 200]) {
        await pg.setViewportSize({ width, height: 800 });
        await pg.evaluate((x) => (document.documentElement.style.fontSize = `${x}%`), font);
        const bad = await pg.evaluate(() => ({
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          els: [...document.querySelectorAll<HTMLElement>(".tl button, .tl a.btn, .tl a.tl-new, .tl-choice, .tl-send")]
            .map((e) => ({ t: (e.textContent || e.tagName).trim().slice(0, 20), r: e.getBoundingClientRect(), cut: e.tagName === "SELECT" || e.tagName === "INPUT" ? 0 : e.scrollWidth - e.clientWidth }))
            .filter((x) => x.r.width && (x.r.height < 43.5 || x.r.width < 21.5 || x.cut > 1 || x.r.right > innerWidth + 0.5))
            .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)} cut${x.cut}`),
        }));
        expect(bad, `${l} ${path} ${width} ${font}%`).toEqual({ over: 0, els: [] });
      }
    }
  });

test("ภาพหน้าจอ", async ({ browser }, info) => {
  test.skip(info.project.name !== "chromium", "ถ่ายครั้งเดียว");
  const big = { deviceScaleFactor: 2 };
  const host = await open(browser, "tl-chromium", "/chat/timeline/new");
  const send = (body: string) =>
    host.evaluate(
      async ([id, body]) => {
        const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)![1]);
        await fetch("/chat/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ id, body, audience: "friends" }) });
      },
      [crypto.randomUUID(), body] as const,
    );
  await send("เสาร์นี้ใครว่างไปหาอะไรอร่อย ๆ กินกันบ้าง");
  await send("GG 🎉");
  for (const l of ["th", "en"]) {
    for (const [name, state, path, wait, w, scheme] of [
      ["empty", "n1", "/chat/timeline", ".tl-empty", 360, "light"],
      ["feed", "tm-chromium", "/chat/timeline", "[data-testid=post]", 360, "light"],
      ["feed-dark", "tm-chromium", "/chat/timeline", "[data-testid=post]", 360, "dark"],
      ["feed-1280", "tm-chromium", "/chat/timeline", "[data-testid=post]", 1280, "light"],
    ] as const) {
      const p = await open(browser, state, "/chat/login", { ...big, viewport: { width: w, height: 800 } });
      if (scheme === "dark") await darkTheme(p);
      await lang(p, l);
      await p.goto(path);
      await expect(p.locator(wait).first()).toBeVisible();
      await p.screenshot({ path: `${SHOTS}/${name}-${l}.png` });
      await p.context().close();
    }
    const c = await open(browser, "tl-chromium", "/chat/login", big);
    await lang(c, l);
    await c.goto("/chat/timeline/new");
    await c.getByTestId("post-body").fill(l === "th" ? "คืนนี้ใครว่างบ้าง" : "Anyone free tonight?");
    await c.screenshot({ path: `${SHOTS}/compose-${l}.png`, fullPage: true });
  }
});
