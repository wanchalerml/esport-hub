/** #stickers-3d (issue #254): คนไทยส่ง คนลาวเห็นลาว · ช่องเลือกโหลดเฉพาะชุดที่เปิด ≤ 250 KB · เทศกาลด้วยเวลาจำลอง · 6 ภาษา 320–1280 สว่าง/มืด */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const SHOTS = "docs/review/stickers-3d";
test.describe.configure({ mode: "serial" }); // ส่งเข้ากลุ่มเดียวกัน
const room = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { group: string }).group)}`;

async function open(b: Browser, who: string, lang: string, o: { width?: number; dark?: boolean; at?: string; reduced?: boolean } = {}): Promise<Page> {
  const ctx = await b.newContext({
    ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 390, height: 800 }, storageState: `${STATE}/${who}.json`,
    reducedMotion: o.reduced ? "reduce" : "no-preference",
  });
  await ctx.addCookies([{ name: "lang", value: lang, url: "https://localhost:8790" }]);
  if (o.dark) await darkTheme(ctx);
  const p = await ctx.newPage();
  if (o.at) await p.clock.setFixedTime(new Date(`${o.at}T12:00:00+07:00`));
  await p.goto(room());
  return p;
}
/** ตัวที่เทสต์นี้ส่งเท่านั้น (เทสต์อื่นส่งสติกเกอร์เข้ากลุ่มเดียวกันพร้อมกันได้) */
const HELLO = ".msg .stk-play img[src*='/everyday/hello.svg']";
const pick = async (p: Page) => {
  await p.locator(".composer button:has(svg[data-icon^=sticker])").click();
  await expect(p.locator(".stk-picker")).toBeVisible();
  return p.locator(".stk-picker");
};
const tab = (p: Page, name: string) => p.locator(".stk-tabs button", { hasText: name }).click();
const names = (p: Page) => p.locator(".stk-grid button").evaluateAll((x) => x.map((e) => e.getAttribute("aria-label")));

test("คนไทยส่ง คนลาวเห็นลาว · เปลี่ยนภาษาแล้วคำเปลี่ยน · ภาพโหลดได้จริง", async ({ browser }) => {
  const lao = await open(browser, "ton", "lo");
  await expect(lao.locator(".composer textarea")).toBeVisible();
  const thai = await open(browser, "nok", "th", { at: "2027-06-10" });
  const k = await pick(thai);
  await tab(thai, "ส้มจี๊ด"); // แท็บแรก = อิ๊กซี่ (#mascot-guide)
  await k.locator('.stk-grid button[aria-label="หวัดดี"]').click();
  const sent = thai.locator(HELLO).last();
  await expect(sent).toHaveAttribute("src", /\/stickers\/3d-\d+\/th\/everyday\/hello\.svg\?p=1/);
  const got = lao.locator(HELLO).last();
  await expect(got).toHaveAttribute("src", /\/lo\/everyday\/hello\.svg/, { timeout: 10_000 });
  await expect(got).toHaveAttribute("alt", "ສະບາຍດີ");
  for (const x of [sent, got]) await expect.poll(() => x.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeGreaterThan(0);
  await thai.screenshot({ path: `${SHOTS}/chat-th.png` });
  await lao.screenshot({ path: `${SHOTS}/chat-lo.png` });
  await lao.context().addCookies([{ name: "lang", value: "en", url: "https://localhost:8790" }]);
  await lao.reload();
  await expect(lao.locator(HELLO).last()).toHaveAttribute("alt", "Hello");
  await thai.context().close();
  await lao.context().close();
});

test("ช่องเลือก 390: โหลดเฉพาะภาพนิ่งของชุดที่เปิด ≤ 250 KB · ลดการเคลื่อนไหว = ไม่โหลดภาพขยับ", async ({ browser }) => {
  const p = await open(browser, "nok", "th", { at: "2027-04-14", reduced: true }); // สงกรานต์ + ปีใหม่ลาว = มีตัวเทศกาลเพิ่ม 2 ตัว
  const got: { url: string; n: number }[] = [];
  p.on("response", async (r) => {
    if (r.url().endsWith("/everyday/still/hello.svg")) return; // ข้อความในห้องจากเทสต์ก่อนหน้า ไม่ใช่ช่องเลือก
    if (/\/stickers\/3d-\d+\//.test(r.url())) got.push({ url: r.url(), n: (await r.body().catch(() => Buffer.alloc(0))).length });
  });
  await pick(p);
  await p.locator(".stk-grid button").last().scrollIntoViewIfNeeded();
  await expect.poll(() => p.locator(".stk-grid img").evaluateAll((x) => x.filter((e) => !(e as HTMLImageElement).naturalWidth).length)).toBe(0);
  await expect.poll(() => got.length).toBeGreaterThanOrEqual(14);
  expect(got.every((g) => g.url.includes("/th/") && g.url.includes("/still/"))).toBe(true);
  expect(new Set(got.map((g) => g.url.split("/").at(-3)))).toEqual(new Set(["guide", "festival"]));
  expect(got.reduce((a, g) => a + g.n, 0)).toBeLessThanOrEqual(250 * 1024);
  for (const g of got) expect(g.n, g.url).toBeLessThanOrEqual(40 * 1024);
  await p.context().close();
});

test("เทศกาล: ก่อนช่วง = ลำดับปกติ · ในช่วง = ขึ้นบนสุดทุกแท็บ · หลังช่วง = กลับ · นอกช่วงยังเลือกได้", async ({ browser }) => {
  const first = async (at: string, name?: string) => {
    const p = await open(browser, "nok", "th", { at });
    await pick(p);
    if (name) await tab(p, name);
    const n = await names(p);
    await p.context().close();
    return n;
  };
  expect((await first("2027-04-05"))[0]).toBe("ยินดีต้อนรับ");
  expect((await first("2027-04-06"))[0]).toBe("สุขสันต์สงกรานต์");
  expect((await first("2027-04-14", "Hype")).slice(0, 3)).toEqual(["สุขสันต์สงกรานต์", "ปีใหม่ลาว", "GG"]);
  expect((await first("2027-04-18"))[0]).toBe("ยินดีต้อนรับ");
  const all = await first("2027-06-10", "เทศกาล");
  expect(all).toHaveLength(8);
  expect(all).toContain("สุขสันต์สงกรานต์");
});

for (const lang of ["th", "lo", "en", "zh-Hans", "ko", "vi"])
  test(`ช่องเลือก ${lang}: 320/360/390/1280 สว่าง/มืด ไม่ล้น · ปุ่ม ≥ 44`, async ({ browser }) => {
    for (const dark of [false, true]) {
      const p = await open(browser, "nok", lang, { dark, at: "2027-06-10" });
      const k = await pick(p);
      for (const width of [320, 360, 390, 1280]) {
        await p.setViewportSize({ width, height: 800 });
        await expect.poll(() => k.locator(".stk-grid img").first().evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
        const r = await p.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth,
          small: [...document.querySelectorAll(".stk-picker button")].filter((e) => { const b = e.getBoundingClientRect(); return b.width < 44 || b.height < 44; }).length,
        }));
        expect(r, `${width} ${dark}`).toEqual({ over: expect.any(Number), small: 0 });
        expect(r.over).toBeLessThanOrEqual(1);
        if (width === 390 || width === 1280) await p.screenshot({ path: `${SHOTS}/picker-${lang}-${width}-${dark ? "dark" : "light"}.png` });
      }
      await p.context().close();
    }
  });
