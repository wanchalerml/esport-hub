/**
 * #timeline-open (issue #239): เปิดไทม์ไลน์ด้วยค่าจริงใน wrangler.jsonc (ไม่ใช้ --var) · ทางเข้า 2 จุด · ฟีดว่างชวนโพสต์แรก
 * จอ 320/360/390 × ตัวหนังสือ 100/200% × 6 ภาษา: ไม่ล้น ไม่ตัดคำ ปุ่มแตะ ≥ 44px
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const SHOTS = "docs/review/timeline-open";
mkdirSync(SHOTS, { recursive: true });
const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
const open = async (b: Browser, state: string, path: string, opt = {}) => {
  const p = await (await b.newContext({ storageState: `.e2e/state/${state}.json`, viewport: { width: 360, height: 800 }, ...opt })).newPage();
  await p.goto(path);
  return p;
};
const lang = (p: Page, value: string) => p.context().addCookies([{ name: "lang", value, domain: "localhost", path: "/", secure: true, sameSite: "Lax" }]);

test("สวิตช์มาจาก wrangler.jsonc จริง · การ์ดอยู่บนสุดของหน้าเพื่อน · แถบในรายการแชท → เปิดไทม์ไลน์", async ({ browser }, info) => {
  expect(readFileSync("playwright.config.ts", "utf8")).not.toContain("TIMELINE_ENABLED");
  const p = await open(browser, `tl-${info.project.name}`, "/chat/friends");
  await expect(p.locator("main > *").first()).toHaveAttribute("data-testid", "timeline-link"); // รอโครงระหว่างโหลดหายก่อน
  await p.getByTestId("timeline-link").click();
  await expect(p.getByTestId("timeline")).toBeVisible();
  await p.goto("/chat/home");
  await p.getByTestId("timeline-strip").click();
  await expect(p.getByTestId("timeline")).toBeVisible();
});

test("360×800: แถบไทม์ไลน์เตี้ย แชทที่ปักหมุดครบ 5 ยังอยู่ในจอ · ค้นหาแชทอยู่ = ซ่อนแถบ", async ({ browser }) => {
  const p = await open(browser, "n1", "/chat/home");
  for (const l of LANGS) {
    await lang(p, l);
    await p.reload();
    const m = await p.evaluate(() => {
      const h = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const row = h(".chatlist .chatrow-wrap");
      return { strip: h('[data-testid="timeline-strip"]').height, last: row.top + scrollY + row.height * 5, nav: h(".tabbar").top };
    });
    expect(m.strip, l).toBeLessThanOrEqual(60);
    expect(m.last, l).toBeLessThanOrEqual(m.nav);
  }
  // พิมพ์ก่อนหน้าพร้อม (เครื่องโหลดหนัก) React ไม่เห็นค่า → ล้างแล้วพิมพ์ใหม่จนหน้ารับ
  await expect(async () => {
    await p.locator("input.search").fill("");
    await p.locator("input.search").fill("zzz");
    await expect(p.getByTestId("timeline-strip")).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test("ฟีดว่าง = ชวนโพสต์แรกและชวนเพื่อน", async ({ browser }) => {
  const p = await open(browser, "n1", "/chat/timeline");
  await expect(p.getByTestId("tl-invite")).toHaveAttribute("href", /\/friends\/add$/);
  await p.getByTestId("tl-first").click();
  await expect(p.getByTestId("post-body")).toBeVisible();
});

for (const l of LANGS)
  test(`ไม่ล้น ${l}: 320/360/390 × 100/200%`, async ({ browser }, info) => {
    const p = await open(browser, "n1", "/chat/friends");
    const f = await open(browser, `tl-${info.project.name}`, "/chat/timeline/new");
    await f.evaluate(async (id) => {
      const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)![1]);
      const party = { kind: "game", topic: "Valorant " + "ยาว".repeat(12), slots: 5 };
      await fetch("/chat/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ id, body: "ใครว่างคืนนี้", audience: "friends", party }) });
    }, crypto.randomUUID());
    for (const [pg, path, wait] of [[p, "/chat/friends", ".tl-entry"], [p, "/chat/home", ".tl-entry"], [p, "/chat/timeline", ".tl-empty"], [f, "/chat/timeline", ".tl-party"], [f, "/chat/timeline/new", ".tl-send"]] as const) {
      await lang(pg, l);
      await pg.goto(path);
      await expect(pg.locator(wait).first()).toBeVisible();
      if (path.endsWith("new"))
        await expect(async () => {
          if (!(await pg.getByTestId("party-form").isVisible())) await pg.getByTestId("party-add").click();
          await expect(pg.getByTestId("party-form")).toBeVisible({ timeout: 1000 });
        }).toPass();
      for (const width of [320, 360, 390]) for (const font of [100, 200]) {
        await pg.setViewportSize({ width, height: 800 });
        await pg.evaluate((x) => (document.documentElement.style.fontSize = `${x}%`), font);
        const bad = await pg.evaluate(() => ({
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          els: [...document.querySelectorAll<HTMLElement>(".tl-entry, .tl button, .tl a.btn, .tl a.tl-new, .tl-choice, .tl-send, .tl-party-form input, .tl-party-form select")]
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
  const send = (body: string, party?: object) =>
    host.evaluate(
      async ([id, body, party]) => {
        const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)![1]);
        await fetch("/chat/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ id, body, audience: "friends", party }) });
      },
      [crypto.randomUUID(), body, party ?? null] as const,
    );
  await send("เสาร์นี้ใครว่างไปหาอะไรอร่อย ๆ กินกันบ้าง");
  await send("ขาดซัพ 1 คน", { kind: "game", topic: "Valorant", slots: 5 });
  await send("GG 🎉");
  for (const l of ["th", "en"]) {
    for (const [name, state, path, wait, w, scheme] of [
      ["friends", "tl-chromium", "/chat/friends", ".tl-entry", 360, "light"],
      ["home", "n1", "/chat/home", ".tl-entry", 360, "light"],
      ["empty", "n1", "/chat/timeline", ".tl-empty", 360, "light"],
      ["feed", "tm-chromium", "/chat/timeline", ".tl-party", 360, "light"],
      ["friends-dark", "tl-chromium", "/chat/friends", ".tl-entry", 360, "dark"],
      ["home-dark", "n1", "/chat/home", ".tl-entry", 360, "dark"],
      ["home-1280", "n1", "/chat/home", ".tl-entry", 1280, "light"],
      ["friends-1280", "tl-chromium", "/chat/friends", ".tl-entry", 1280, "light"],
    ] as const) {
      const p = await open(browser, state, "/chat/login", { ...big, viewport: { width: w, height: 800 }, colorScheme: scheme });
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
