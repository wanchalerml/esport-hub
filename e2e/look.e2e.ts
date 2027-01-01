/** #theme-toggle (issue #260): การ์ด "หน้าตาแอป" · จำค่า · ตามเครื่องเปลี่ยนทันที · หน้าแรกจากเซิร์ฟเวอร์ถูกสีตั้งแต่ภาพแรก */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const open = async (b: Browser, cookies: Record<string, string> = {}, device: "light" | "dark" = "light", width = 390) => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", colorScheme: device, viewport: { width, height: 844 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies(Object.entries({ lang: "th", ...cookies }).map(([name, value]) => ({ name, value, url: BASE })));
  const p = await ctx.newPage();
  // แอปส่ง Cross-Origin-Opener-Policy: same-origin → Firefox สลับกลุ่มหน้าต่างตอนเข้าหน้าแรก ค่า media ที่จำลองไว้หลุด (matchMedia ตอบค่าเดิม)
  // เข้าแอปก่อนแล้วค่อยตั้งใหม่ หน้าถัดไปอยู่กลุ่มเดิม ค่าจึงติดทุกเบราว์เซอร์
  await p.goto(`${BASE}/chat/login`);
  await p.emulateMedia({ colorScheme: device === "dark" ? "light" : "dark" });
  await p.emulateMedia({ colorScheme: device });
  expect(await p.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)).toBe(device === "dark");
  return p;
};
const state = (p: Page) =>
  p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-arena-theme"),
    fg: getComputedStyle(document.body).color,
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  }));
const LIGHT = { theme: null, fg: "rgb(10, 16, 32)", bar: "#FFFFFF" };
const DARK = { theme: "dark", fg: "rgb(241, 245, 249)", bar: "#0A1020" };
const pick = (p: Page, value: string) => p.getByTestId("look-card").locator(`input[value="${value}"]`).check();

test("ไม่เคยเลือก/ค่าแปลก บนเครื่องโหมดมืด = สว่าง · dark = มืดจากเซิร์ฟเวอร์ · auto = ตามเครื่องและเปลี่ยนตามทันที", async ({ browser }) => {
  for (const [cookie, device, want] of [[undefined, "dark", LIGHT], ["neon", "dark", LIGHT], ["light", "dark", LIGHT], ["dark", "light", DARK], ["auto", "dark", DARK], ["auto", "light", LIGHT]] as const) {
    const p = await open(browser, cookie ? { arena_theme: cookie } : {}, device);
    await p.goto(`${BASE}/chat/home`);
    await expect.poll(() => state(p), { message: `${cookie} บน ${device}` }).toEqual(want);
    if (cookie === "auto") {
      await p.emulateMedia({ colorScheme: device === "dark" ? "light" : "dark" });
      await expect.poll(() => state(p)).toEqual(device === "dark" ? LIGHT : DARK);
    }
    await p.context().close();
  }
  const p = await open(browser, { arena_theme: "dark" });
  expect(await (await p.request.get(`${BASE}/chat/home`)).text()).toMatch(/<html[^>]*data-arena-theme="dark"/);
  await p.context().close();
});

test("การ์ดในตั้งค่า: เปลี่ยนทันทีไม่โหลดหน้าใหม่ · cookie ของเครื่องนี้ 1 ปี · ปิดเปิดใหม่ค่ายังอยู่", async ({ browser }) => {
  const p = await open(browser);
  await p.goto(`${BASE}/chat/settings`);
  await expect(p.getByTestId("look-card").locator('input[value="light"]')).toBeChecked();
  await p.evaluate(() => ((window as unknown as { __same: number }).__same = 1));
  await pick(p, "dark");
  await expect.poll(() => state(p)).toEqual(DARK);
  expect(await p.evaluate(() => (window as unknown as { __same?: number }).__same)).toBe(1);
  const c = (await p.context().cookies(BASE)).find((x) => x.name === "arena_theme")!;
  expect({ value: c.value, domain: c.domain, path: c.path, secure: c.secure, sameSite: c.sameSite }).toEqual({ value: "dark", domain: "localhost", path: "/", secure: true, sameSite: "Lax" });
  expect(c.expires - Date.now() / 1000).toBeGreaterThan(364 * 86400);
  await p.goto(`${BASE}/chat/home`);
  await expect.poll(() => state(p)).toEqual(DARK);
  await p.goto(`${BASE}/chat/settings`);
  await expect(p.getByTestId("look-card").locator('input[value="dark"]')).toBeChecked();
  await pick(p, "light");
  await expect.poll(() => state(p)).toEqual(LIGHT);
  await p.context().close();
});

/** #glass-ui (issue #252) */
const surface = (p: Page) =>
  p.evaluate(() => {
    const cs = (s: string, pseudo?: string) => (document.querySelector(s) ? getComputedStyle(document.querySelector(s)!, pseudo) : null);
    const alpha = (c?: string) => (c?.startsWith("rgba") ? Number(c.split(",")[3].replace(")", "")) : c ? 1 : null);
    const sky = cs(".app, .room-shell", "::before")?.backgroundImage;
    const shown = [...document.querySelectorAll(".app *, .room-shell *")].filter((e) => { const f = getComputedStyle(e).backdropFilter; return f && f !== "none"; });
    return { look: document.documentElement.getAttribute("data-arena-look"), sky: !!sky && sky !== "none", list: alpha(cs(".chatlist")?.backgroundColor), nav: alpha(cs(".tabbar")?.backgroundColor), msgs: alpha(cs(".msgs")?.backgroundColor), bubble: alpha(cs(".msg .bubble")?.backgroundColor), composer: alpha(cs(".composer")?.backgroundColor), rowBlur: shown.filter((e) => e.closest(".chatlist, .msgs, .composer")).length };
  });

test("พื้นผิว: ไม่เคยเลือก/ค่าแปลก = กระจก ข มากับหน้าแรก · ทึบ = ทึบ · ห้องแชทพื้นกับฟองทึบ · ไม่เบลอต่อแถว", async ({ browser }) => {
  const room = (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm;
  for (const [cookie, want] of [[undefined, "glass-b"], ["neon", "glass-b"], ["glass-a", "glass-a"], ["solid", "solid"]] as const) {
    const p = await open(browser, cookie ? { arena_look: cookie } : {});
    expect(await (await p.request.get(`${BASE}/chat/home`)).text()).toContain(`data-arena-look="${want}"`);
    const glass = want !== "solid";
    await p.goto(`${BASE}/chat/home`);
    await p.locator(".chatrow").first().waitFor();
    const home = await surface(p);
    expect(home).toMatchObject({ look: want, sky: glass, rowBlur: 0 });
    expect([home.list! < 1, home.nav! < 1]).toEqual([glass, glass]);
    await p.goto(`${BASE}/chat/c/${encodeURIComponent(room)}`);
    await p.locator(".msg .bubble").first().waitFor();
    const r = await surface(p);
    expect(r).toMatchObject({ look: want, bubble: 1 });
    if (glass) expect([r.msgs, r.composer! < 1, r.rowBlur]).toEqual([1, true, 0]);
    await p.context().close();
  }
});

test("เครื่องขอเพิ่มความต่างสี = ทึบเอง · หน้าล็อกอินไม่มีกระจก", async ({ browser }) => {
  const p = await open(browser);
  await p.emulateMedia({ contrast: "more" });
  await p.goto(`${BASE}/chat/home`);
  await p.locator(".chatrow").first().waitFor();
  expect(await p.evaluate(() => matchMedia("(prefers-contrast: more)").matches)).toBe(true);
  expect(await surface(p)).toMatchObject({ look: "solid", sky: false, list: 1, nav: 1 });
  await p.context().clearCookies();
  await p.emulateMedia({ contrast: "no-preference" });
  await p.goto(`${BASE}/chat/login`);
  expect(await p.locator(".app, .room-shell").count()).toBe(0);
  expect(await p.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe("rgb(244, 246, 250)");
  await p.context().close();
});

test("การ์ดหน้าตาแอป 6 ภาษา 320–1280: ไม่ล้น ปุ่ม ≥ 44px · เปลี่ยนพื้นผิวทันที · เมนูลอยไม่บังปุ่มแชทใหม่และแถวสุดท้าย", async ({ browser }) => {
  for (const width of [320, 390, 1280]) {
    const p = await open(browser, {}, "light", width);
    for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
      await p.context().addCookies([{ name: "lang", value: lang, url: BASE }]);
      await p.goto(`${BASE}/chat/settings`);
      const opts = p.locator(".look-opt");
      await expect(opts).toHaveCount(6);
      await expect(opts.last()).toBeVisible(); // หน้าสตรีม: รอให้เนื้อหาจริงขึ้นก่อนวัด
      const bad = await opts.evaluateAll((els) => els.filter((e) => { const o = e.getBoundingClientRect(), t = e.querySelector(".look-t")!.getBoundingClientRect(); return o.height < 44 || o.width < 44 || t.left < o.left || t.right > o.right || t.bottom > o.bottom; }).map((e) => `${e.textContent} ${JSON.stringify([e.getBoundingClientRect(), e.querySelector(".look-t")!.getBoundingClientRect()].map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round)))}`));
      expect(bad, `${lang} ${width}`).toEqual([]);
      await expect(p.locator(".look-hint")).toBeVisible();
      expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${lang} ${width} ล้น`).toBeLessThanOrEqual(0);
    }
    await pick(p, "solid");
    await expect.poll(async () => (await surface(p)).look).toBe("solid");
    await pick(p, "glass-a");
    await expect.poll(async () => (await surface(p)).look).toBe("glass-a");
    await p.goto(`${BASE}/chat/home`);
    await p.locator(".chatrow").first().waitFor();
    const box = async (s: string) => (await p.locator(s).last().boundingBox())!;
    const [nav, fab] = [await box(".tabbar"), await box(".fab")];
    if (width < 1024) {
      expect(fab.y + fab.height).toBeLessThanOrEqual(nav.y);
      expect(Math.abs(nav.height - 58), "แถบลอยสูง 58px ตาม look-contract").toBeLessThan(0.6);
      expect(nav.x).toBe(width < 360 ? 3 : 10);
      await p.evaluate(() => scrollTo(0, 1e6));
      expect((await box(".chatrow")).y + (await box(".chatrow")).height).toBeLessThanOrEqual((await box(".tabbar")).y);
    }
    await p.context().close();
  }
});

test("กล่องแจ้งก่อนคุยกับ AI (ส่งข้อมูลออก) ทึบบนกระจก · หน้าย่อยที่ตัวหนังสือ 200% ไม่ล้น", async ({ browser }) => {
  const p = await open(browser, { arena_look: "glass-b" });
  await p.goto(`${BASE}/chat/support`);
  const box = p.locator(".support-notice");
  if (await box.count()) expect(await box.first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(255, 255, 255)");
  await p.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.documentElement.style.setProperty("font-size", "200%")));
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({ width, height: 844 });
    for (const path of ["/home", "/friends", "/friends/add", "/new/group", "/starred", "/timeline", "/timeline/new", "/support", "/settings", "/settings/privacy", "/settings/account"]) {
      await p.goto(`${BASE}/chat${path}`);
      expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} ${width}`).toBeLessThanOrEqual(1);
    }
  }
  await p.context().close();
});

test("service worker: หน้าที่เก็บไว้ในเครื่องก่อนเปลี่ยนหน้าตา เปิดใหม่ได้หน้าตาใหม่ตั้งแต่เฟรมแรก", async ({ browserName }) => {
  test.skip(browserName !== "chromium", "service worker + Cache Storage — Chromium");
  const b = await chromium.launch({ args: ["--ignore-certificate-errors"] });
  try {
    const c = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "allow", viewport: { width: 390, height: 844 }, storageState: `${STATE}/nok.json` });
    // จดหน้าตาในเฟรมแรกที่เบราว์เซอร์จะวาด
    await c.addInitScript(() => requestAnimationFrame(() => { const h = document.documentElement; (window as unknown as { first: unknown }).first = [h.getAttribute("data-arena-theme"), h.getAttribute("data-arena-look")]; }));
    const p = await c.newPage();
    await p.goto(`${BASE}/chat/home`);
    await p.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15_000 });
    await p.reload();
    await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
    const old = () => p.evaluate(async () => { for (const k of await caches.keys()) { const r = await (await caches.open(k)).match(`${location.origin}/chat/home`); if (r) return (await r.text()).match(/<html[^>]*>/)?.[0] ?? ""; } return ""; });
    await p.reload();
    await expect.poll(old, { timeout: 10_000 }).toContain('data-arena-look="glass-b"');
    await p.evaluate(() => { const a = (window as unknown as { arenaLook: { set(k: string, v: string): boolean } }).arenaLook; a.set("theme", "dark"); a.set("look", "solid"); });
    expect(await old(), "ในเครื่องยังเป็นหน้าเก่า").toContain('data-arena-look="glass-b"');
    const res = await p.goto(`${BASE}/chat/home`);
    expect(res?.fromServiceWorker()).toBe(true);
    expect(await p.evaluate(() => (window as unknown as { first: unknown }).first)).toEqual(["dark", "solid"]);
    await p.locator(".tabbar").waitFor();
    await expect.poll(() => state(p)).toMatchObject({ theme: "dark" });
    expect(await p.evaluate(() => document.documentElement.getAttribute("data-arena-look"))).toBe("solid");
  } finally {
    await b.close();
  }
});

test("ป๊อปอัปบนกระจกทึบเสมอ: แผ่นเมนูแชท · แผ่นติดตั้งแอป", async ({ browser }) => {
  for (const theme of ["light", "dark"]) {
    const p = await open(browser, { arena_look: "glass-b", arena_theme: theme });
    const solid = (s: string) => p.locator(s).first().evaluate((e) => getComputedStyle(e).backgroundColor);
    await p.goto(`${BASE}/chat/home`);
    await p.locator(".chatrow").first().waitFor();
    // การ์ดธรรมดาโปร่ง แต่การ์ดในป๊อปอัปทึบ
    // วาดและวัดในจังหวะเดียว: ถ้าแยกขั้น React อาจวาดหน้าทับก่อนวัด การ์ดทดลองหลุดจากหน้า แล้วอ่านสีได้ค่าว่าง (WebKit บน CI)
    const bg = await p.evaluate(() => {
      const main = document.querySelector(".app-main")!;
      main.insertAdjacentHTML("beforeend", '<section class="card" id="t-pane">x</section><div class="install-sheet" role="dialog" id="t-sheet" style="display:none"><div class="card" id="t-pop">x<input class="search" id="t-in"></div></div>');
      const of = (id: string) => getComputedStyle(document.getElementById(id)!).backgroundColor;
      const r = { pane: of("t-pane"), pop: of("t-pop"), input: of("t-in") };
      for (const id of ["t-pane", "t-sheet"]) document.getElementById(id)!.remove();
      return r;
    });
    expect(bg.pane, theme).toMatch(/^rgba/);
    for (const v of [bg.pop, bg.input]) expect(v, theme).toMatch(/^rgb\(/);
    await p.locator('.chatrow[data-kind="dm"]').first().click({ button: "right" });
    await p.getByTestId("pin-sheet").waitFor();
    expect(await solid('[data-testid="pin-sheet"] > *'), `${theme} แผ่นเมนูแชท`).toMatch(/^rgb\(/);
    await p.context().close();
  }
});
