// #avatar-crop-safe-area (Kelvin 9 ธ.ค. 20:03): Android ปุ่มนำทาง 3 ปุ่ม บังปุ่ม "ใช้รูปนี้" ของแผ่นครอปรูปโปรไฟล์
// ทุกแผ่นล่าง/ป๊อปอัปใช้คลาสกลาง .sheet-panel + .sheet-actions → ปุ่มหลักอยู่ในจอเต็มตัว ≥ 44px กดได้ (elementFromPoint)
// บนจอแคบ/เตี้ย/แนวนอน + ตัวอักษร 200% + แถบนำทางจำลอง 48px (ทับล่างจอ + --sheet-safe-b = 48px แบบ safe-area)
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const SHOTS = "docs/review/sheet-safe-area";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { group: string };
const NAV = 48;
const SCREENS = [
  { w: 360, h: 640 },
  { w: 360, h: 800 },
  { w: 390, h: 844 },
  { w: 280, h: 653 },
  { w: 844, h: 390 },
];
// รูป PNG จริงขนาด 64×48 (createImageBitmap ต้องถอดรหัสได้)
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAYklEQVR4nO3PQQkAMAzAwAqrfyZrIvY4BoEIuMzZ/brhgga0oAEtaEALGtCCBrSgAS1oQAsa0IIGtKABLWhACxrQgga0oAEtaEALGtCCBrSgAS1oQAsa0IIGtKABLWhACx67nJIA4m9ID9wAAAAASUVORK5CYII=",
  "base64",
);

/** แถบนำทางของเครื่องจำลอง: ทับล่างจอ 48px (กดทะลุไม่ได้) + safe-area ล่าง 48px */
async function fakeNavBar(page: Page) {
  await page.addStyleTag({ content: `:root { --sheet-safe-b: ${NAV}px !important; }` });
  await page.evaluate((nav) => {
    const d = document.createElement("div");
    d.id = "fake-android-nav";
    d.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${nav}px;background:#000;z-index:2147483647`;
    document.body.appendChild(d);
  }, NAV);
}

/** ตัวอักษร 200% (แบบชุดตรวจกลาง arena-superapp text200) */
async function text200(page: Page) {
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => el.id !== "fake-android-nav");
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize));
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"));
  });
  await page.waitForTimeout(150);
}

/** ปุ่มหลักอยู่ในจอเต็มตัว (เหนือแถบนำทาง) ≥ 44px และจุดกลางปุ่มเป็นปุ่มนั้นจริง (ไม่มีอะไรบัง) */
async function expectReachable(page: Page, sel: string) {
  const btn = page.locator(sel);
  await expect(btn).toBeVisible();
  const vp = page.viewportSize()!;
  const r = (await btn.boundingBox())!;
  expect(r.height).toBeGreaterThanOrEqual(44);
  expect(r.width).toBeGreaterThanOrEqual(44);
  expect(r.y).toBeGreaterThanOrEqual(0);
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(r.y + r.height).toBeLessThanOrEqual(vp.height - NAV + 0.5);
  const hit = await page.evaluate(([s, x, y]) => {
    const el = document.elementFromPoint(x as number, y as number);
    const b = document.querySelector(s as string);
    return !!el && !!b && (el === b || b.contains(el));
  }, [sel, r.x + r.width / 2, r.y + r.height / 2]);
  expect(hit, `${sel} ถูกบังที่จุดกลาง`).toBe(true);
}

for (const s of SCREENS) {
  for (const big of [false, true]) {
    if (big && !(s.w === 360)) continue; // ตัวอักษร 200%: 360×640 และ 360×800
    const tag = `${s.w}x${s.h}${big ? " · ตัวอักษร 200%" : ""}`;

    test(`แผ่นครอปรูปโปรไฟล์ ${tag}: ปุ่มใช้รูป + ยกเลิก กดได้เหนือแถบนำทาง`, async ({ browser, browserName }) => {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: s.w, height: s.h }, storageState: `${STATE}/nok.json` });
      const page = await ctx.newPage();
      await page.goto("/chat/settings");
      // ปุ่ม "อัปโหลดรูป" (ปุ่มแรกของแถว · กดหลัง hydrate) → เลือกไฟล์ → แผ่นครอป
      const up = page.locator('input[type=file][accept="image/jpeg,image/png,image/webp"]').locator("xpath=preceding-sibling::button[last()]");
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), up.click()]);
      await chooser.setFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByTestId("crop-sheet")).toBeVisible();
      await fakeNavBar(page);
      if (big) await text200(page);
      if (s.w === 360 && s.h === 800 && !big && browserName === "chromium") {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/crop-360x800-after.png` });
      }
      await expectReachable(page, "[data-testid=crop-use]");
      await expectReachable(page, "[data-testid=crop-sheet] .sheet-actions > .btn:not(.btn-primary)");
      // กดได้จริง: ยกเลิกปิดแผ่น
      await page.locator("[data-testid=crop-sheet] .sheet-actions > .btn:not(.btn-primary)").click();
      await expect(page.getByTestId("crop-sheet")).toHaveCount(0);
      await ctx.close();
    });

    test(`แผ่นเพิ่มสมาชิกกลุ่ม + แผ่นถามวันเกิด ${tag}: ปุ่มล่างกดได้`, async ({ browser }) => {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: s.w, height: s.h }, storageState: `${STATE}/nok.json` });
      const page = await ctx.newPage();
      await page.goto(`/chat/c/${data().group}`);
      await expect(page.locator(".menu button[aria-expanded]").first()).toBeVisible();
      await page.locator(".menu button[aria-expanded]").first().click();
      await page.locator(".menu-pop [role=menuitem]").nth(1).click();
      await expect(page.getByTestId("group-sheet")).toBeVisible();
      await fakeNavBar(page);
      if (big) await text200(page);
      await expectReachable(page, "[data-testid=group-add-confirm]");
      await expectReachable(page, "[data-testid=group-sheet] .sheet-actions > .btn:not(.btn-primary)");
      await page.locator("[data-testid=group-sheet] .sheet-actions > .btn:not(.btn-primary)").click();
      await expect(page.getByTestId("group-sheet")).toHaveCount(0);

      // ไม่รอผล (แผ่นค้างจนกดบันทึก/ยกเลิก) · ปิด context แล้ว promise ถูกตัด = ปกติ
      page.evaluate(() => (window as unknown as { __arenaAskAge?: () => Promise<boolean> }).__arenaAskAge?.()).catch(() => {});
      await expect(page.getByTestId("age-sheet")).toBeVisible();
      if (big) await text200(page);
      await expectReachable(page, "[data-testid=age-sheet] .sheet-actions > .btn-primary");
      await expectReachable(page, "[data-testid=age-sheet] .sheet-actions > .btn:not(.btn-primary)");
      await ctx.close();
    });
  }
}
