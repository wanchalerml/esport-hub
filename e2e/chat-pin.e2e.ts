// #chat-pin (Kelvin 21:57 "ปักหมุดแชท กับปักหมุดกลุ่ม"): ปักแชท 1:1/กลุ่ม/ห้องเซิร์ฟเวอร์ไว้บนสุด · ปักล่าสุดก่อน · ไอคอนหมุดที่แถว
// มือถือกดค้าง · คอมคลิกขวา/ปุ่ม ⋯ · ปุ่มในหัวห้อง · แผ่นเมนู .sheet-panel/.sheet-actions ปุ่ม ≥ 44 · เกิน 5 = "ปักหมุดได้สูงสุด 5"
// หมุดเป็นของบัญชี → ใช้บัญชีแยกต่อเบราว์เซอร์ (pin-<browser>) และรันเรียงในไฟล์นี้
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const STATE = ".e2e/state";
const SHOTS = "docs/review/chat-pin";
const SCREENS = [
  { w: 360, h: 800, touch: true },
  { w: 390, h: 844, touch: true },
  { w: 1280, h: 800, touch: false },
];

const rows = (page: Page) => page.locator(".chatlist .chatrow-wrap");
const row = (page: Page, text: string) => rows(page).filter({ has: page.locator(".title", { hasText: text }) }).first();

/** ล้างหมุดของบัญชีนี้ (เริ่มทุกเทสจากศูนย์) */
async function clearPins(page: Page) {
  await page.evaluate(async () => {
    const csrf = document.cookie.match(/(?:^|; )(?:__Host-)?eh_csrf=([^;]+)/)?.[1] ?? "";
    const list = (await (await fetch("/chat/api/chats")).json()) as { room: string; pinned_at: number | null }[];
    for (const r of list.filter((x) => x.pinned_at !== null))
      await fetch("/chat/api/chats/pins", { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": decodeURIComponent(csrf) }, body: JSON.stringify({ room: r.room, pinned: false }) });
  });
}

/** กดค้าง 650ms ด้วยนิ้ว (pointer events แบบ touch) */
async function longPress(page: Page, sel: ReturnType<typeof row>) {
  await expect(sel).toBeVisible(); // หน้าแชท stream มาในกล่องซ่อนก่อนสลับเข้าที่ (loading.tsx) → ตอนนั้นวัดกล่องไม่ได้
  const box = (await sel.boundingBox())!;
  const at = { clientX: box.x + box.width / 3, clientY: box.y + box.height / 2, pointerType: "touch", isPrimary: true, pointerId: 7, bubbles: true };
  const a = sel.locator(".chatrow");
  await a.dispatchEvent("pointerdown", at);
  await page.waitForTimeout(650);
  await a.dispatchEvent("pointerup", at);
}

async function expectButton(page: Page, sel: string) {
  const b = page.locator(sel);
  await expect(b).toBeVisible();
  const r = (await b.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(r.height).toBeGreaterThanOrEqual(44);
  expect(r.width).toBeGreaterThanOrEqual(44);
  expect(r.y + r.height).toBeLessThanOrEqual(vp.height + 0.5);
  expect(r.x + r.width).toBeLessThanOrEqual(vp.width + 0.5);
}

async function pinFromSheet(page: Page) {
  await expect(page.getByTestId("pin-sheet")).toBeVisible();
  await expectButton(page, "[data-testid=pin-toggle]");
  await expectButton(page, "[data-testid=pin-sheet] .sheet-actions > .btn:not(.btn-primary)");
  await page.getByTestId("pin-toggle").click();
  await expect(page.getByTestId("pin-sheet")).toHaveCount(0);
}

for (const s of SCREENS) {
  test(`ปักหมุด ${s.w}×${s.h}: ${s.touch ? "กดค้าง" : "ปุ่ม ⋯ + คลิกขวา"} → บนสุด · ปักล่าสุดก่อน · หัวห้องเลิกปักได้`, async ({ browser, browserName }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch && browserName !== "firefox", storageState: `${STATE}/pin-${browserName}.json` });
    const page = await ctx.newPage();
    await page.goto("/chat/home");
    await expect(rows(page).first()).toBeVisible();
    await clearPins(page);
    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    if (s.w === 360 && browserName === "chromium") {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/list-360x800-before.png` });
    }
    const group = `Pin group ${browserName}`;
    const dmName = (await page.locator('.chatlist .chatrow-wrap[data-kind="dm"] .title').first().innerText()).trim();
    const dmRow = page.locator(`.chatlist .chatrow-wrap[data-kind="dm"]`).filter({ hasText: dmName }).first();

    // 1) ปักกลุ่ม
    if (s.touch) await longPress(page, row(page, group));
    else {
      await row(page, group).hover();
      await expect(row(page, group).getByTestId("chatrow-more")).toBeVisible();
      await expectButton(page, `.chatrow-wrap:has-text("${group}") [data-testid=chatrow-more]`);
      await row(page, group).getByTestId("chatrow-more").click();
    }
    if (s.w === 360 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/sheet-360x800.png` });
    await pinFromSheet(page);
    await expect(rows(page).first()).toContainText(group);
    await expect(rows(page).first().locator(".row-pin")).toBeVisible();
    await expect(page).toHaveURL(/\/chat\/home/); // กดค้างไม่เปิดห้อง

    // 2) ปักแชท 1:1 (คอม: คลิกขวา) → ปักล่าสุดอยู่บนสุด
    if (s.touch) await longPress(page, dmRow);
    else await dmRow.locator(".chatrow").click({ button: "right" });
    await pinFromSheet(page);
    await expect(rows(page).nth(0)).toContainText(dmName);
    await expect(rows(page).nth(1)).toContainText(group);

    // 3) ตามทุกเครื่อง: โหลดใหม่ลำดับเดิม (เก็บฝั่งเซิร์ฟเวอร์)
    await page.reload();
    await expect(rows(page).nth(0)).toContainText(dmName);
    await expect(rows(page).nth(1)).toContainText(group);
    if (s.w === 360 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/list-360x800-after-pin.png` });
    if (s.w === 1280 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/list-1280x800-after-pin.png` });

    // 4) หน้าห้องกลุ่ม: เมนู ⋯ บนหัวห้อง มี ปักหมุด/เลิกปัก (aria-checked) → เลิกปัก
    await row(page, group).locator(".chatrow").click();
    await expect(page).toHaveURL(/\/chat\/c\//);
    const more = page.locator("header.app-top .menu > button[aria-expanded]");
    await more.click();
    const item = page.getByTestId("room-pin");
    await expect(item).toHaveAttribute("aria-checked", "true");
    await item.click();
    await expect(item).toHaveCount(0);
    await more.click();
    await expect(item).toHaveAttribute("aria-checked", "false");
    await more.click();
    await page.goto("/chat/home");
    await expect(rows(page).nth(0)).toContainText(dmName);
    await expect(row(page, group).locator(".row-pin")).toHaveCount(0);

    // 5) เต็ม 5 (จำลองคำตอบเซิร์ฟเวอร์) → บอกเพดาน ไม่เด้งตัวเก่า
    await page.route("**/chat/api/chats/pins", (r) => r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "pin_limit" }) }));
    if (s.touch) await longPress(page, row(page, group));
    else await row(page, group).locator(".chatrow").click({ button: "right" });
    await page.getByTestId("pin-toggle").click();
    await expect(page.getByTestId("pin-error")).toBeVisible();
    await expect(page.getByTestId("pin-error")).toContainText("5");
    await expect(page.getByTestId("pin-sheet")).toBeVisible();
    await page.locator("[data-testid=pin-sheet] .sheet-actions > .btn:not(.btn-primary)").click();
    await expect(rows(page).nth(0)).toContainText(dmName);
    await page.unroute("**/chat/api/chats/pins");
    await clearPins(page);
    await ctx.close();
  });
}

test("ตัวอักษร 200% ที่ 360: แผ่นปักหมุดปุ่มอยู่ในจอ ≥ 44", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 640 }, hasTouch: true, storageState: `${STATE}/pin-${browserName}.json` });
  const page = await ctx.newPage();
  await page.goto("/chat/home");
  await expect(rows(page).first()).toBeVisible();
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"));
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize));
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"));
  });
  await page.locator(".chatlist .chatrow-wrap .chatrow").first().click({ button: "right" });
  await expect(page.getByTestId("pin-sheet")).toBeVisible();
  await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll<HTMLElement>("[data-testid=pin-sheet] *"));
    const sizes = all.map((el) => parseFloat(getComputedStyle(el).fontSize));
    all.forEach((el, i) => el.style.setProperty("font-size", `${sizes[i] * 2}px`, "important"));
  });
  await expectButton(page, "[data-testid=pin-toggle]");
  await expectButton(page, "[data-testid=pin-sheet] .sheet-actions > .btn:not(.btn-primary)");
  await ctx.close();
});
