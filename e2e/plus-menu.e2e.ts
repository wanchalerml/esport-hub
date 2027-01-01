// #84-plus-menu (Kelvin 14:52): + ซ้ายช่องพิมพ์ → เมนูแถว (ไอคอนสี + ชื่อ) · คอม ≥ 600 = กล่องลอยเหนือปุ่ม · มือถือ = แผ่นล่าง
// ปิด: คลิกข้างนอก / Esc / เลือกแล้ว · ลูกศรขึ้นลง + Enter · role=menu · + หมุนเป็น × · แต่ละแถวเปิดตัวเลือกไฟล์/แผ่นถูก
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });
const STATE = ".e2e/state";
const SHOTS = "docs/review/plus-menu";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { composer: Record<string, string> };

async function open(browser: Browser, browserName: string, w: number, h: number) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/cp-${browserName}.json` });
  const page = await ctx.newPage();
  await page.goto(`/chat/c/${encodeURIComponent(data().composer[browserName])}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page };
}
const menu = (p: Page) => p.getByTestId("plus-sheet");
const rows = (p: Page) => menu(p).locator("[role=menuitem]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!));

for (const s of [
  { w: 360, h: 800 },
  { w: 768, h: 1024 },
  { w: 1280, h: 800 },
]) {
  test(`${s.w}×${s.h}: เปิด/ปิดเมนู + (ข้างนอก/Esc/เลือก) · role=menu · + หมุน · ลูกศร+Enter · ไม่ล้นจอ`, async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, browserName, s.w, s.h);
    const btn = page.getByTestId("plus-btn");
    await btn.click();
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toHaveAttribute("role", "menu");
    await expect(btn).toHaveAttribute("aria-expanded", "true");
    await expect(btn).toHaveAttribute("aria-haspopup", "menu");
    // + หมุนเป็น × (45°)
    const tf = await btn.locator("svg").evaluate((e) => getComputedStyle(e).transform);
    expect(tf).not.toBe("none");
    const ids = await rows(page);
    expect(ids).toEqual(expect.arrayContaining(["plus-file", "plus-library", "plus-audio", "plus-sticker"]));
    expect(ids.indexOf("plus-file")).toBe(0);
    // แต่ละแถว: ไอคอนสี + ชื่อ 1 บรรทัด · สูง ≥ 44 · อยู่ในจอ
    for (const id of ids) {
      const r = (await page.getByTestId(id).boundingBox())!;
      expect(r.height).toBeGreaterThanOrEqual(44);
      expect(r.x).toBeGreaterThanOrEqual(-0.5);
      expect(r.x + r.width).toBeLessThanOrEqual(s.w + 0.5);
      expect(r.y + r.height).toBeLessThanOrEqual(s.h + 0.5);
      await expect(page.getByTestId(id).locator(".plus-ico")).toBeVisible();
      expect(await page.getByTestId(id).locator(".plus-ico").evaluate((e) => getComputedStyle(e).backgroundColor), `${id} มีวงสี`).not.toBe("rgba(0, 0, 0, 0)");
    }
    const mb = (await menu(page).boundingBox())!;
    const bb = (await btn.boundingBox())!;
    if (s.w >= 600) {
      // กล่องลอยชิดปุ่ม: อยู่เหนือปุ่ม · ซ้ายใกล้ปุ่ม · ไม่เต็มจอ
      expect(mb.y + mb.height).toBeLessThanOrEqual(bb.y + 8);
      expect(Math.abs(mb.x - bb.x)).toBeLessThan(40);
      expect(mb.width).toBeLessThan(360);
    } else {
      // แผ่นล่างเต็มกว้าง ชิดล่าง
      expect(mb.width).toBeGreaterThanOrEqual(s.w - 1);
      expect(mb.y + mb.height).toBeGreaterThanOrEqual(s.h - 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (browserName === "chromium" && (s.w === 360 || s.w === 1280)) await page.screenshot({ path: `${SHOTS}/plus-menu-${s.w}x${s.h}.png` });

    // คีย์บอร์ด: โฟกัสแถวแรก → ลงไปแถวสติกเกอร์ → Enter = เปิดตัวเลือกสติกเกอร์ + ปิดเมนู
    await expect(page.getByTestId("plus-file")).toBeFocused();
    const target = ids.indexOf("plus-sticker");
    for (let i = 0; i < target; i++) await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("plus-sticker")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator(".stk-picker").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Esc ปิด + โฟกัสกลับปุ่ม +
    await btn.click();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await expect(btn).toBeFocused();

    // คลิกข้างนอก (รายการข้อความ) ปิด
    await btn.click();
    await expect(menu(page)).toBeVisible();
    await page.mouse.click(Math.round(s.w / 2), 120);
    await expect(menu(page)).toHaveCount(0);

    // คอม: กด + ซ้ำ = ปิด (มือถือ แผ่นล่างบังปุ่ม → ปิดด้วยแตะข้างนอก/Esc ตามด้านบน)
    if (s.w >= 600) {
      await btn.click();
      await btn.click();
      await expect(menu(page)).toHaveCount(0);
    }
    await ctx.close();
  });
}

test("เลือกแต่ละแถว → ตัวเลือกไฟล์/แผ่นที่ถูกต้อง · เครื่องไม่มีกล้อง = ซ่อนแถวกล้อง", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, browserName, 390, 844);
  const btn = page.getByTestId("plus-btn");
  const choose = async (id: string) => {
    await btn.click();
    const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId(id).click()]);
    await expect(menu(page)).toHaveCount(0);
    return fc.element();
  };
  const doc = await choose("plus-file");
  expect(await doc.getAttribute("accept")).toContain(".pdf");
  const lib = await choose("plus-library");
  expect(await lib.getAttribute("accept")).toContain("image/png");
  expect(await lib.getAttribute("capture")).toBeNull();
  const aud = await choose("plus-audio");
  expect(await aud.getAttribute("accept")).toContain(".mp3");
  const ids = await (async () => (await btn.click(), await rows(page)))();
  await page.keyboard.press("Escape");
  const hasCam = await page.evaluate(async () => matchMedia("(pointer: coarse)").matches || (await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? []).some((d) => d.kind === "videoinput"));
  expect(ids.includes("plus-camera")).toBe(hasCam);
  if (hasCam) {
    const cam = await choose("plus-camera");
    expect(await cam.getAttribute("capture")).toBe("environment");
  }
  if (ids.includes("plus-location")) {
    await btn.click();
    await page.getByTestId("plus-location").click();
    await expect(page.getByTestId("loc-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await ctx.close();
});

test("มือถือมีกล้อง (pointer coarse): แถวกล้องแสดง + เปิดกล้อง", async ({ browser, browserName }) => {
  test.skip(browserName === "firefox", "Firefox ไม่รองรับ hasTouch/isMobile emulation");
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, storageState: `${STATE}/cp-${browserName}.json` });
  const page = await ctx.newPage();
  await page.goto(`/chat/c/${encodeURIComponent(data().composer[browserName])}`);
  await page.waitForSelector(".composer textarea");
  await page.getByTestId("plus-btn").click();
  await expect(page.getByTestId("plus-camera")).toBeVisible();
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("plus-camera").click()]);
  expect(await fc.element().getAttribute("capture")).toBe("environment");
  await ctx.close();
});

test("ตัวอักษร 200% ที่ 360: ทุกแถวอยู่ในจอ ไม่ล้น", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, browserName, 360, 800);
  await page.getByTestId("plus-btn").click();
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("[role=menu] *"))) el.style.setProperty("font-size", `${parseFloat(getComputedStyle(el).fontSize) * 2}px`, "important");
  });
  for (const id of await rows(page)) {
    const b = page.getByTestId(id);
    await b.scrollIntoViewIfNeeded();
    const r = (await b.boundingBox())!;
    expect(r.x + r.width).toBeLessThanOrEqual(360.5);
    expect(r.y + r.height).toBeLessThanOrEqual(800.5);
    expect(r.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await ctx.close();
});
