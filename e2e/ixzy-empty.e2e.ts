/** #ixzy-empty (issue #256 ข): บัญชีใหม่เห็นอิ๊กซี่ครบ 5 หน้าว่าง · ปุ่มหลัก 1 ปุ่ม ≥ 44px · ไม่ล้น 6 ภาษา · มือถือโหลดภาพ ≤ 13 KB ต่อหน้า · หน้าที่มีข้อมูลไม่เห็น */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const SHOTS = "docs/review/ixzy-empty";
mkdirSync(SHOTS, { recursive: true });
const PAGES = [
  ["home", "/chat/home", "tour-chat", /\/friends\/add$/],
  ["friends", "/chat/friends", "empty-friends", /\/friends\/add$/],
  ["group", "/chat/new/group", "empty-group", /\/friends\/add$/],
  ["timeline", "/chat/timeline", "empty-timeline", /\/timeline\/new$/],
  ["starred", "/chat/starred", "empty-star", /\/home$/],
] as const;
const open = async (b: Browser, state: string, lang: string, opt = {}) => {
  const c = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `.e2e/state/${state}.json`, viewport: { width: 390, height: 844 }, ...opt });
  await c.addCookies([{ name: "lang", value: lang, domain: "localhost", path: "/", secure: true, sameSite: "Lax" }]);
  return c.newPage();
};
const pic = (p: Page) => p.locator("main img[data-pic]");
const loaded = (p: Page) => expect.poll(() => pic(p).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`${lang}: 5 หน้าว่างมีอิ๊กซี่ + ปุ่มหลักปุ่มเดียว · 320/360/390/1280 ไม่ล้น`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th" && lang !== "vi", "WebKit/Firefox ตรวจไทยกับเวียดนาม (คำยาวสุด)");
    const p = await open(browser, "ixe", lang);
    for (const [name, path, img, href] of PAGES) {
      await p.goto(path);
      await expect(pic(p), name).toHaveCount(1);
      await expect(pic(p)).toHaveAttribute("data-pic", img);
      await expect(pic(p)).toHaveAttribute("alt", "");
      await loaded(p);
      const main = p.locator("main .btn-primary:visible");
      await expect(main, name).toHaveCount(1);
      await expect(main).toHaveAttribute("href", href);
      for (const width of [320, 360, 390, 1280]) {
        await p.setViewportSize({ width, height: 844 });
        const r = await p.evaluate(() => {
          const i = document.querySelector<HTMLImageElement>("main img[data-pic]")!;
          const b = [...document.querySelectorAll<HTMLElement>("main .btn-primary")].find((e) => e.offsetWidth)!;
          return { over: document.documentElement.scrollWidth - innerWidth, pic: Math.abs(i.getBoundingClientRect().height - Number(i.getAttribute("height"))), btn: b.getBoundingClientRect().height, cut: b.scrollWidth - b.clientWidth };
        });
        expect(r.over, `${name} ${width} ล้น`).toBeLessThanOrEqual(1);
        expect(r.pic, `${name} ${width} ที่จอง = ที่วาดจริง`).toBeLessThanOrEqual(1);
        expect(r.btn, `${name} ${width} ปุ่ม`).toBeGreaterThanOrEqual(44);
        expect(r.cut, `${name} ${width} ปุ่มตัดคำ`).toBeLessThanOrEqual(1);
      }
      await p.setViewportSize({ width: 390, height: 844 });
    }
    await p.context().close();
  });

test("ลิงก์คู่มือเดิมยังอยู่ · ปุ่มหน้าติดดาวพาไปหน้าแชท", async ({ browser }) => {
  const p = await open(browser, "ixe", "th");
  await p.goto("/chat/home");
  await expect(p.locator('main .empty a[href$="/help"]')).toBeVisible();
  await p.goto("/chat/friends");
  await expect(p.locator('main .empty a[href$="/help#friends"]')).toBeVisible();
  await p.goto("/chat/starred");
  await p.getByTestId("stars-to-chats").click();
  await expect(p).toHaveURL(/\/home$/);
  await p.context().close();
});

test("หน้าที่มีข้อมูลไม่มีอิ๊กซี่ · ปุ่มเพิ่มเพื่อนยังอยู่บนสุด", async ({ browser }) => {
  const p = await open(browser, "nok", "th");
  for (const [path, ready] of [["/chat/home", ".chatrow:not(.pinned-ai)"], ["/chat/friends", ".person"], ["/chat/new/group", ".pick-row"]] as const) {
    await p.goto(path);
    await expect(p.locator(`main ${ready}`).first()).toBeVisible();
    await expect(pic(p), path).toHaveCount(0);
  }
  await p.goto("/chat/friends");
  await expect(p.getByTestId("add-friend-btn")).toHaveCount(1);
  await p.context().close();
});

for (const dpr of [2, 3])
  test(`มือถือจอ ${dpr} เท่า โหลดภาพหน้าว่าง ≤ 13 KB ต่อหน้า`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "วัดขนาดที่โหลดรอบเดียวพอ");
    const p = await open(browser, "ixe", "th", { deviceScaleFactor: dpr });
    for (const [name, path] of PAGES) {
      const got: Promise<number>[] = [];
      const on = (r: import("@playwright/test").Response) => r.url().includes("/ui-3d/") && got.push(r.body().then((b) => b.length));
      p.on("response", on);
      await p.goto(path);
      await loaded(p);
      p.off("response", on);
      const n = (await Promise.all(got)).reduce((a, x) => a + x, 0);
      expect(n, name).toBeGreaterThan(1000);
      expect(n, name).toBeLessThanOrEqual(13 * 1024);
    }
    await p.context().close();
  });

test("ภาพรีวิว", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ถ่ายรอบเดียวพอ");
  for (const theme of ["light", "dark"] as const)
    for (const width of [390, 1280]) {
      const p = await open(browser, "ixe", "th", { viewport: { width, height: width === 390 ? 844 : 800 }, deviceScaleFactor: 2 });
      if (theme === "dark") await darkTheme(p);
      for (const [name, path] of PAGES) {
        await p.goto(path);
        await loaded(p);
        await p.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
      }
      await p.context().close();
    }
});
