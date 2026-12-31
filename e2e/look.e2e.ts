/** #theme-toggle (issue #260): การ์ด "หน้าตาแอป" · จำค่า · ตามเครื่องเปลี่ยนทันที · หน้าแรกจากเซิร์ฟเวอร์ถูกสีตั้งแต่ภาพแรก */
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const open = async (b: Browser, cookies: Record<string, string> = {}, device: "light" | "dark" = "light", width = 390) => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", colorScheme: device, viewport: { width, height: 844 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies(Object.entries({ lang: "th", ...cookies }).map(([name, value]) => ({ name, value, url: BASE })));
  return ctx.newPage();
};
const state = (p: Page) =>
  p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-arena-theme"),
    fg: getComputedStyle(document.body).color,
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  }));
const LIGHT = { theme: null, fg: "rgb(10, 16, 32)", bar: "#FFFFFF" };
const DARK = { theme: "dark", fg: "rgb(241, 245, 249)", bar: "#111A2E" };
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
