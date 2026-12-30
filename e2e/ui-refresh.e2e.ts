/** #ui-refresh-chat (issue #241) ขั้น 1 — หน้าเข้าสู่ระบบ · รายการแชท · ห้องแชท · เพื่อน
 * 6 ภาษา × 320/360/390/768/1280 × ตัวหนังสือ 100/200% ไม่ล้นแนวนอน · ภาพ 3D มีขนาดล่วงหน้า · จำนวนแชทต่อจอไม่น้อยลง · เว้นรอยบาก iPhone */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const BASE = "https://localhost:8790";
const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };
const WIDTHS = [320, 360, 390, 768, 1280];

/** ขนาดตัวหนังสือของเครื่อง 200%: คูณ font-size ที่คำนวณได้ของทุก element ที่มีตัวหนังสือ (แบบเดียวกับการซูมข้อความ) */
const bigText = (page: Page, f: number) =>
  page.evaluate((f) => {
    const els = [...document.querySelectorAll<HTMLElement>("body *")].filter((e) => !(e instanceof SVGElement));
    const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => e.style.setProperty("font-size", `${sizes[i] * f}px`, "important"));
  }, f);
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`${lang}: 4 หน้าไม่ล้น 320–1280 · ตัวหนังสือ 100/200%`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th" && lang !== "vi", "WebKit/Firefox ตรวจไทยกับเวียดนาม (คำยาวสุด)");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    const page = await ctx.newPage();
    const anon = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block" });
    await anon.addCookies([{ name: "lang", value: lang, url: BASE }]);
    const out = await anon.newPage();
    for (const [p, path, ready] of [[out, "/chat/login", ".login form"], [page, "/chat/home", ".chatrow"], [page, "/chat/friends", "[data-testid=add-friend-btn]"], [page, `/chat/c/${encodeURIComponent(data().dm)}`, ".composer textarea"]] as const) {
      await p.setViewportSize({ width: 320, height: 800 });
      await p.goto(`${BASE}${path}`);
      await p.locator(ready).first().waitFor();
      for (const f of [1, 2]) {
        if (f === 2) await bigText(p, 2);
        for (const width of WIDTHS) {
          await p.setViewportSize({ width, height: 800 });
          expect(await overflow(p), `${path} ${width}px ${f * 100}%`).toBeLessThanOrEqual(1);
        }
      }
    }
    await ctx.close();
    await anon.close();
  });
}

test("หน้าเข้าสู่ระบบ: ภาพต้อนรับมีขนาดล่วงหน้า · ปุ่ม Google ใหญ่สุดและอยู่ก่อนอีเมล · ปุ่ม ≥ 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/chat/login`);
  const pic = page.locator("img[data-pic=chat]");
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const [attr, box] = await Promise.all([pic.evaluate((i: HTMLImageElement) => Number(i.getAttribute("height"))), pic.boundingBox()]);
  expect(Math.abs(box!.height - attr)).toBeLessThanOrEqual(1); // ที่จอง = ที่วาดจริง → หน้าไม่กระโดด
  const g = (await page.getByTestId("google-btn").boundingBox())!;
  const mail = (await page.locator("form button.btn-primary").boundingBox())!;
  expect(g.height).toBeGreaterThan(mail.height);
  expect(g.y).toBeLessThan(mail.y);
  expect(mail.height).toBeGreaterThanOrEqual(44);
});

test("หน้าเข้าสู่ระบบ iPhone จอใหญ่: โลโก้ไม่ทับ Dynamic Island (safe area บน 59px)", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "จำลอง safe area ได้เฉพาะ Chromium (CDP)");
  await page.setViewportSize({ width: 430, height: 932 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 59, bottom: 34 } } as never);
  await page.goto(`${BASE}/chat/login`);
  expect((await page.locator("header.top").boundingBox())!.y).toBeGreaterThanOrEqual(59 + 16);
});

test("รายการแชท 360×800: แถวสูงไม่เกินเดิม → จำนวนแชทต่อจอไม่น้อยลง", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 800 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: "en", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat/home`);
  await page.locator(".chatrow").first().waitFor();
  const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>(".chatlist .chatrow")].map((e) => e.getBoundingClientRect());
    // มีแถบไทม์ไลน์ (#timeline-open) = วัดจากใต้แถบ
    const search = (document.querySelector('[data-testid="timeline-strip"]') ?? document.querySelector("input.search"))!.getBoundingClientRect();
    const pad = getComputedStyle(document.querySelector(".chatrow")!);
    return { gap: rows[0].top - search.bottom, max: Math.max(...rows.map((x) => x.height)), pad: parseFloat(pad.paddingTop) + parseFloat(pad.paddingBottom) };
  });
  expect(r.gap).toBeLessThanOrEqual(10.5); // การ์ดขาวไม่กินที่เหนือแถวแรก
  expect(r.pad).toBe(20); // ระยะในแถวเท่าเดิม
  expect(r.max).toBeLessThanOrEqual(74); // 48 รูป + 20 ระยะ (หรือ 2 บรรทัด) + เส้น
  await ctx.close();
});

/** ปุ่มที่ไล่สีฟ้า→เขียวและมองเห็นอยู่ */
const heroes = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>("a, button")].filter((e) => e.checkVisibility() && /34, 211, 238/.test(getComputedStyle(e).backgroundImage)).map((e) => e.className));

for (const colorScheme of ["light", "dark"] as const) {
  test(`แบบ ข ${colorScheme}: ปุ่มไล่สี 1 ปุ่มต่อหน้า (แชทใหม่ · เพิ่มเพื่อน · ส่งข้อความ)`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", colorScheme, storageState: `${STATE}/nok.json` });
    const page = await ctx.newPage();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [path, ready, cls] of [["/home", "a.fab", /^fab$/], ["/friends", "[data-testid=add-friend-btn]", /btn-hero/], [`/c/${encodeURIComponent(data().dm)}`, ".composer .mic-btn", /mic-btn/]] as const) {
        await page.goto(`${BASE}/chat${path}`);
        await page.locator(ready).first().waitFor();
        const h = await heroes(page);
        expect(h, `${path} ${width}`).toHaveLength(1);
        expect(h[0]).toMatch(cls);
      }
      await expect(async () => {
        await page.locator(".composer textarea").fill("gg");
        await expect(page.locator('.composer button[type="submit"]')).toBeVisible({ timeout: 1000 });
      }).toPass();
      expect(await heroes(page)).toHaveLength(1);
    }
    await ctx.close();
  });
}

test("แบบ ข หน้าว่าง: มีทั้งเพิ่มเพื่อนและแชทใหม่ → ไล่สีแค่ปุ่มเพิ่มเพื่อน", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "สมัครบัญชีใหม่ครั้งเดียวพอ");
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const who = `hero${Date.now().toString(36).slice(-6)}`;
  await page.goto(`${BASE}/chat/login`);
  await page.fill("input[type=email]", `${who}@example.com`);
  await page.click("form button.btn-primary");
  await page.goto((await page.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  await page.fill("input[name=username]", who);
  await page.click("form button.btn-primary");
  await page.waitForURL("**/home");
  await page.locator(".empty .btn-hero").waitFor();
  await expect(page.locator("a.fab")).toBeVisible();
  expect(await heroes(page)).toEqual([expect.stringContaining("btn-hero")]);
  await ctx.close();
});
