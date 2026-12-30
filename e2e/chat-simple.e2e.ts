/**
 * #chat-simple (issue #247): เมนูหลัก 4 ปุ่ม · ลิงก์เก่าของเซิร์ฟเวอร์/เกมไม่พัง · ห้องเซิร์ฟเวอร์เดิมยังใช้ได้ · หน้าจอไม่มีคำว่าตี้/เกม 6 ภาษา
 */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { channel: string; server: string };
const open = async (b: Browser, state: string | null, width = 390, lang = "th") => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 844 }, ...(state ? { storageState: `${STATE}/${state}.json` } : {}) });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return { ctx, page: await ctx.newPage() };
};
/** เมนู: ปุ่มครบ ≥44px ชื่อไม่ถูกตัด ไม่ล้นจอ */
const menu = (p: Page, sel: string) =>
  p.locator(sel).evaluateAll((els) => ({
    hrefs: els.map((e) => e.getAttribute("href")!.replace(/\?.*/, "")),
    bad: els
      .map((e) => ({ r: e.getBoundingClientRect(), l: e.querySelector("span:not(.badge)") as HTMLElement }))
      .filter((x) => x.r.height < 44 || x.r.width < 44 || x.r.left < 0 || x.r.right > innerWidth + 0.5 || x.l.scrollWidth > x.l.clientWidth + 1)
      .map((x) => `${x.l.textContent} ${Math.round(x.r.width)}x${Math.round(x.r.height)} ${x.l.scrollWidth}>${x.l.clientWidth}`),
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));

for (const l of LANGS)
  test(`เมนู 4 ปุ่ม ${l}: 320–1280 · ตัวหนังสือ 100/200% · เว็บปกติและโหมด Super Apps`, async ({ browser }) => {
    test.setTimeout(120_000);
    const want = ["/chat/home", "/chat/friends", "/chat/timeline", "/chat/settings"];
    for (const [q, sel] of [["", ".tabbar a.tab"], ["?app=superapp", ".wa-toptabs a"]] as const) {
      const { ctx, page } = await open(browser, "nok", 390, l);
      await ctx.route("https://app.aaiixz.com/**", (r) => r.fulfill({ status: 404, body: "" }));
      await page.goto(`${BASE}/chat/home${q}`);
      await expect(page.locator(sel)).toHaveCount(4);
      await expect(page.locator(sel).first()).toBeVisible();
      for (const width of [320, 360, 390, 768, 1024, 1280]) for (const font of [100, 200]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate((x) => (document.documentElement.style.fontSize = `${x}%`), font);
        expect(await menu(page, sel), `${l}${q} ${width} ${font}%`).toEqual({ hrefs: want, bad: [], over: 0 });
      }
      await ctx.close();
    }
  });

test("ลิงก์เก่า: เซิร์ฟเวอร์/ค้นหา/เกม → หน้าแชท · ตั้งค่าเกม → ตั้งค่า · ยังไม่ล็อกอิน → login · ลิงก์เชิญบอกว่าปิดแล้ว", async ({ browser }) => {
  const { ctx, page } = await open(browser, "nok");
  for (const [from, to] of [["/servers", "/home"], ["/discover", "/home"], ["/games", "/home"], ["/g/valorant", "/home"], ["/games?zone=th", "/home"], ["/settings/games", "/settings"]]) {
    const r = await page.goto(`${BASE}/chat${from}`);
    expect(r!.status(), from).toBe(200);
    expect(new URL(page.url()).pathname, from).toBe(`/chat${to}`);
  }
  for (const state of ["nok", null]) {
    const x = await open(browser, state);
    const r = await x.page.goto(`${BASE}/chat/invite/OLDCODE1`);
    expect(r!.status()).toBe(200);
    await expect(x.page.getByTestId("invite-closed")).toContainText("ลิงก์เชิญนี้ปิดแล้ว");
    await x.ctx.close();
  }
  const anon = await open(browser, null);
  await anon.page.goto(`${BASE}/chat/servers`);
  await expect(anon.page).toHaveURL(/\/chat\/login\?next=%2Fhome/);
  await anon.ctx.close();
  await ctx.close();
});

test("ห้องเซิร์ฟเวอร์เดิม: เปิดจากรายการแชท ส่งข้อความ เปิดหน้าสมาชิก · ไม่มีปุ่มสร้างลิงก์เชิญ/เลือกเกม · คนนอกไปหน้าแชท", async ({ browser }) => {
  const { ctx, page } = await open(browser, "nok");
  const d = data();
  await page.goto(`${BASE}/chat/home`);
  await page.locator(`.chatrow[data-kind="channel"]`, { hasText: "AaiixZ Fans" }).first().click();
  await page.waitForURL(/\/c\/channel/);
  const text = `old room ${Date.now()}`;
  await page.locator(".composer textarea").fill(text);
  await page.locator(".composer form button[type=submit]").click();
  await expect(page.locator(".bubble", { hasText: text })).toHaveCount(1); // ชั่วครู่ตอนส่งอาจมีตัวชั่วคราว + ตัวจริง → ต้องเหลือตัวเดียว
  await page.goto(`${BASE}/chat/s/${d.server}`);
  await expect(page.locator(`main a[href*="/c/"]`).first()).toBeVisible();
  await expect(page.locator("[data-guide=invite], input[name=disc], .gp-chips")).toHaveCount(0);
  const back = page.locator(".app-top .back").first();
  await expect(back).toHaveAttribute("href", /\/chat\/home$/);
  await ctx.close();
  const out = await open(browser, "mint");
  await out.page.goto(`${BASE}/chat/s/${d.server}`);
  await expect(out.page).toHaveURL(/\/chat\/home$/);
  await out.ctx.close();
});

/** คำที่ต้องไม่เหลือบนหน้าจอ (ชื่อที่ผู้ใช้ตั้งเองอยู่ใน main ของหน้าแชท จึงไม่ตรวจหน้านั้น) */
const BAD = /ตี้|เกม|\bgam(e|es|ers|ing)\b|\bparty\b|discover|游戏|组队|게임|파티|ເກມ|ປາຕີ້/i;
for (const l of LANGS)
  test(`ไม่มีคำว่าตี้/เกมบนหน้าจอ ${l}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, page } = await open(browser, "n1", 390, l);
    for (const path of ["/friends", "/timeline", "/timeline/new", "/settings", "/settings/profile", "/settings/privacy", "/settings/assistant", "/new", "/new/group", "/help", "/invite/x"]) {
      await page.goto(`${BASE}/chat${path}`);
      await expect(page.locator("main").last()).toBeVisible();
      await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
      expect(BAD.exec(await page.locator("body").innerText())?.[0] ?? null, `${l} ${path}`).toBeNull();
    }
    await ctx.close();
  });
