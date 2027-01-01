/**
 * #timeline T1 (issue #213): โพสต์ข้อความ → เพื่อนเห็น · เฉพาะฉัน/เพื่อนบางคน · ลบแล้วหายทันที · รายงาน · ลากเน็ตหลุดแล้วโพสต์ไม่ซ้ำ
 * จอ 320/360 × ตัวหนังสือ 100/150% × 6 ภาษา: ไม่ล้น ปุ่มแตะ ≥ 44px
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const SHOTS = "docs/review/timeline";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });

const open = async (b: Browser, who: "tl" | "tm", br: string, path = "/chat/timeline", opt = {}) => {
  const p = await (await b.newContext({ storageState: `${STATE}/${who}-${br}.json`, viewport: { width: 390, height: 844 }, ...opt })).newPage();
  await p.goto(path);
  return p;
};
const card = (p: Page, text: string) => p.getByTestId("post").filter({ hasText: text });
async function write(p: Page, text: string, who = "friends", then?: () => Promise<void>) {
  await p.goto("/chat/timeline/new");
  await p.getByTestId(`who-${who}`).check();
  await then?.();
  await p.getByTestId("post-body").fill(text);
  await p.getByTestId("post-send").click();
  await expect(card(p, text)).toBeVisible();
}

test("โพสต์ → เพื่อนเห็น · เฉพาะฉันและซ่อนจากเพื่อน = เพื่อนไม่เห็น · ลบแล้วหาย", async ({ browser }, info) => {
  const br = info.project.name;
  const a = await open(browser, "tl", br, "/chat/friends");
  await expect(a.locator(".tabbar")).toHaveCount(1); // โครงระหว่างโหลดมีแถบของตัวเอง → รอหน้าจริงแทนที่
  await a.locator(".tabbar .tab-timeline").click();
  await expect(a.getByTestId("timeline")).toBeVisible();
  const n = Date.now();
  await write(a, `วันนี้อากาศดี ${n}`);
  await write(a, `ของฉันคนเดียว ${n}`, "me");
  await write(a, `ซ่อนจากแบงก์ ${n}`, "some", async () => {
    await a.getByTestId("who-except").click();
    await expect(a.getByTestId("post-send")).toBeDisabled(); // ยังไม่เลือกใคร = โพสต์ไม่ได้
    await a.locator(".tl-person input").first().check();
  });
  const b = await open(browser, "tm", br);
  await expect(card(b, `วันนี้อากาศดี ${n}`)).toBeVisible();
  await expect(card(b, `ของฉันคนเดียว ${n}`)).toHaveCount(0);
  await expect(card(b, `ซ่อนจากแบงก์ ${n}`)).toHaveCount(0);
  const mine = card(a, `วันนี้อากาศดี ${n}`);
  await mine.getByTestId("post-menu").click();
  await mine.getByTestId("post-delete").click();
  await mine.getByTestId("post-delete-yes").click();
  await expect(mine).toHaveCount(0);
  await b.reload();
  await expect(b.getByTestId("timeline").getByRole("status")).toHaveText("");
  await expect(card(b, `วันนี้อากาศดี ${n}`)).toHaveCount(0);
});

test("เน็ตหลุดหลังเซิร์ฟเวอร์รับแล้ว → กดโพสต์ซ้ำ = โพสต์เดียว · ข้อความในช่องไม่หาย", async ({ browser }, info) => {
  const a = await open(browser, "tl", info.project.name, "/chat/timeline/new");
  const text = `เน็ตหลุด ${Date.now()}`;
  await a.route("**/chat/api/posts", async (r) => {
    await r.fetch();
    await r.abort();
  }, { times: 1 });
  await a.getByTestId("post-body").fill(text);
  await a.getByTestId("post-send").click();
  await expect(a.locator(".err[role=alert]")).toBeVisible();
  await expect(a.getByTestId("post-body")).toHaveValue(text);
  await a.getByTestId("post-send").click();
  await expect(card(a, text)).toHaveCount(1);
});

test("เน็ตช้า หน้าขึ้นก่อนโค้ดพร้อม: คำที่พิมพ์ไม่หาย · ยังเลือกผู้เห็นไม่ได้ (ไม่เด้งกลับเป็นเพื่อนเอง)", async ({ browser }, info) => {
  const a = await (await browser.newContext({ storageState: `${STATE}/tl-${info.project.name}.json`, serviceWorkers: "block" })).newPage();
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  await a.route("**/_next/static/**/*.js*", async (r) => {
    await gate;
    await r.continue();
  });
  await a.goto("/chat/timeline/new", { waitUntil: "commit" });
  await a.getByTestId("post-body").last().fill("พิมพ์ก่อน");
  await expect(a.getByTestId("who-me").last()).toBeDisabled();
  go();
  await a.getByTestId("who-me").check();
  await expect(a.getByTestId("post-body")).toHaveValue("พิมพ์ก่อน");
  await expect(a.getByTestId("post-send")).toBeEnabled();
  await expect(a.getByTestId("who-me")).toBeChecked();
});

test("เพื่อนรายงานโพสต์ได้ · โหลดฟีดไม่สำเร็จ = บอก + ลองใหม่ได้", async ({ browser }, info) => {
  const br = info.project.name;
  const text = `ให้รายงาน ${Date.now()}`;
  await write(await open(browser, "tl", br), text);
  const b = await open(browser, "tm", br, "/chat/friends");
  await b.route("**/chat/api/posts?*", (r) => r.abort(), { times: 1 });
  await b.goto("/chat/timeline");
  await b.getByRole("button", { name: "ลองใหม่" }).click();
  await card(b, text).getByTestId("post-menu").click();
  const sent = b.waitForResponse((r) => r.url().endsWith("/chat/api/reports"));
  await card(b, text).locator(".tl-menu button").first().click();
  const form = card(b, text).locator(".tl-menu form");
  await form.locator("button.primary, button[type=submit]").first().click();
  expect((await sent).status()).toBe(201);
});

test("จอ 320/360 · ตัวหนังสือ 100/150% · 6 ภาษา: ไม่ล้น ปุ่มแตะ ≥ 44px", async ({ browser }, info) => {
  const br = info.project.name;
  const a = await open(browser, "tl", br);
  await write(a, `${Date.now()} ` + "ข้อความยาวที่ไม่ใช่ตัวใหญ่ ".repeat(8) + "https://example.com/" + "a".repeat(60));
  for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
    await a.context().addCookies([{ name: "lang", value: locale, domain: new URL(a.url()).hostname, path: "/", secure: true, sameSite: "Lax" }]);
    for (const path of ["/chat/timeline", "/chat/timeline/new"]) {
      await a.goto(path);
      if (path.endsWith("new")) await a.getByTestId("who-some").check();
      else await card(a, "example.com").first().getByTestId("post-menu").click();
      for (const width of [320, 360]) for (const font of [100, 150]) {
        await a.setViewportSize({ width, height: 740 });
        await a.evaluate((f) => (document.documentElement.style.fontSize = `${f}%`), font);
        const bad = await a.evaluate(() => {
          const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const small = [...document.querySelectorAll<HTMLElement>(".tl button, .tl a.tl-new, .tl a.btn, .tl-choice, .tl-person")]
            .map((e) => ({ t: e.textContent?.trim().slice(0, 20), r: e.getBoundingClientRect(), cut: e.scrollWidth - e.clientWidth }))
            .filter((x) => x.r.width && (x.r.height < 43.5 || x.r.width < 43.5 || x.cut > 1 || x.r.right > innerWidth + 0.5))
            .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)} cut${x.cut}`);
          return { over, small };
        });
        expect(bad, `${locale} ${path} ${width} ${font}%`).toEqual({ over: 0, small: [] });
      }
    }
  }
});

test("ภาพหน้าจอ", async ({ browser }, info) => {
  test.skip(info.project.name !== "chromium", "ถ่ายครั้งเดียว");
  const a = await open(browser, "tl", "chromium");
  await write(a, `ตี้ใคร ตี้มัน แต่ขอขิงข้าว 😆 ${Date.now() % 1000}`);
  for (const scheme of ["light", "dark"] as const) {
    const b = await open(browser, "tm", "chromium", "/chat/timeline", { deviceScaleFactor: 2 });
    if (scheme === "dark") await darkTheme(b).then(() => b.reload());
    await expect(b.getByTestId("post").first()).toBeVisible();
    await b.screenshot({ path: `${SHOTS}/feed-${scheme}.png` });
    const c = await open(browser, "tl", "chromium", "/chat/timeline/new", { deviceScaleFactor: 2 });
    if (scheme === "dark") await darkTheme(c).then(() => c.reload());
    await c.getByTestId("who-some").check();
    await c.getByTestId("post-body").fill("เสาร์นี้ใครว่างบ้าง");
    await c.locator(".tl-person input").first().check();
    await c.screenshot({ path: `${SHOTS}/compose-${scheme}.png`, fullPage: true });
  }
});
