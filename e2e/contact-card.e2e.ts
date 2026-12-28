/**
 * #contact-card (issue #206 PR B): มือถือจำลอง 360px · ปุ่ม + → คอนแทค → เลือกเพื่อน → การ์ดในฟอง (ดูโปรไฟล์ / เพิ่มเพื่อน)
 * - ผู้รับ (cc3 ไม่ใช่เพื่อน cc2) เห็นปุ่ม "เพิ่มเพื่อน" · กดค้างการ์ด → แผ่นล่างไม่มี คัดลอก/แก้ไข · ส่งต่อได้ (ป้ายส่งต่อ + การ์ดเดิม)
 * - หน้าโปรไฟล์เพื่อน มีปุ่ม "แชร์คอนแทค" · ตั้งค่าความเป็นส่วนตัวมีสวิตช์ "ให้เพื่อนแชร์คอนแทคของฉัน"
 * - ภาพ 360px ไทย/อังกฤษ ตัวหนังสือ 100% / 150% → docs/review/contact-card/ (ไม่ track)
 * Chromium (CDP touch) · cc1 ส่งการ์ด cc2 เข้าห้องกับ cc3 (serial)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/contact-card";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { ccView: string; ccFriend: string; ccFriendId: string };
const path = (room: string) => `/c/${encodeURIComponent(room)}`;

/** WebView textZoom (จาก e2e/msg-forward + ขยายทีละตัว) */
function textZoom(f: number) {
  if (f === 1) return;
  const orig = new WeakMap<Element, number>();
  // ทีละตัวตามลำดับเอกสาร (พ่อก่อนลูก) → ลูกที่เกิดทีหลังใต้พ่อที่ขยายแล้วไม่ถูกขยายซ้ำ (การ์ดโหลดแบบ async)
  const apply = (els: Element[]) => {
    for (const el of els) {
      const own = parseFloat(getComputedStyle(el).fontSize);
      const p = el.parentElement;
      const base = p && orig.has(p) && Math.abs(own - parseFloat(getComputedStyle(p).fontSize)) < 0.01 ? orig.get(p)! : own;
      orig.set(el, base);
      (el as HTMLElement).style.setProperty("font-size", `${base * f}px`, "important");
    }
  };
  const all = (root: Element) => [root, ...root.querySelectorAll("*")].filter((el) => !orig.has(el));
  const start = () => {
    apply(all(document.documentElement));
    new MutationObserver((ms) => {
      const add: Element[] = [];
      for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element) add.push(...all(n));
      if (add.length) apply(add);
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "touch ผ่าน CDP — Chromium");
  browser = await chromium.launch();
});
test.afterAll(async () => browser?.close());

async function open(who: "cc1" | "cc2" | "cc3", url: string, lang = "th", zoom = 1, wait = ".composer textarea") {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: 360, height: 760 },
    hasTouch: true,
    isMobile: true,
    storageState: `${STATE}/${who}.json`,
  });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  await ctx.addInitScript(textZoom, zoom);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}${url}`);
  await page.waitForSelector(wait);
  return { ctx, page, errors };
}

async function touchHold(page: Page, loc: Locator, ms: number) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + 12, y: b.y + 12 }] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** ไม่มีอะไรล้นจอ 360px */
async function noOverflow(page: Page) {
  const over = await page.evaluate(() =>
    [...document.querySelectorAll(".contact-card, .contact-picker, .contact-row")]
      .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .map((el) => el.className),
  );
  expect(over).toEqual([]);
}

test("ปุ่ม + → คอนแทค → ส่งการ์ดเพื่อน · ผู้รับเห็นการ์ด + เพิ่มเพื่อน · กดค้างการ์ด → ไม่มีคัดลอก/แก้ไข · ส่งต่อได้", async () => {
  test.setTimeout(180_000);
  const { ccView, ccFriend } = data();
  const me = await open("cc1", path(ccView));
  const p = me.page;
  await p.getByTestId("plus-btn").click();
  await p.getByTestId("plus-contact").click();
  const picker = p.getByTestId("contact-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator(".contact-row").first()).toContainText("ฉัน"); // ตัวเองอยู่บนสุด
  for (const r of await picker.locator(".contact-row").all()) expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await picker.getByRole("searchbox").fill("friend");
  await expect(picker.locator(".contact-row", { hasText: "CC Viewer" })).toHaveCount(0);
  await noOverflow(p);
  await p.screenshot({ path: `${SHOTS}/picker-th-100.png` });
  await picker.locator(".contact-row", { hasText: "CC Friend" }).click();
  await expect(picker).toHaveCount(0);
  const mine = p.locator(".msg", { has: p.getByTestId("contact-card") }).last();
  await expect(mine.getByTestId("contact-card")).toHaveAttribute("data-state", "ok");
  await expect(mine).toContainText("CC Friend");
  await expect(mine).not.toContainText("👤"); // ข้อความสำรองไม่โชว์ซ้ำในฟอง
  // กดค้างการ์ด → แผ่นล่าง: ไม่มี คัดลอก/แก้ไข · ส่งต่อไปห้องกับ cc2
  await touchHold(p, mine.getByTestId("contact-card"), 700);
  const sheet = p.getByTestId("msg-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "คัดลอก" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "แก้ไข" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "ส่งต่อ" }).click();
  const fw = p.getByTestId("forward-sheet");
  await fw.locator(`.share-row[data-room="${ccFriend}"]`).click();
  await fw.getByTestId("forward-send").click();
  await expect(p.getByTestId("fwd-done")).toContainText("ส่งต่อแล้ว");
  expect(me.errors).toEqual([]);
  await me.ctx.close();

  // ผู้รับ (ไม่ใช่เพื่อน CC Friend): การ์ด + ปุ่มเพิ่มเพื่อน + ดูโปรไฟล์ · ภาพ th/en 100%/150%
  for (const [lang, zoom] of [["th", 1], ["en", 1], ["th", 1.5], ["en", 1.5]] as const) {
    const v = await open("cc3", path(ccView), lang, zoom);
    const card = v.page.getByTestId("contact-card").last();
    await expect(card).toHaveAttribute("data-state", "ok", { timeout: 10_000 });
    await expect(card).toContainText("CC Friend");
    await expect(card.getByRole("button", { name: lang === "th" ? "เพิ่มเพื่อน" : "Add friend" })).toBeVisible();
    await expect(card.getByRole("link", { name: lang === "th" ? "ดูโปรไฟล์" : "View profile" })).toBeVisible();
    for (const b of await card.locator(".btn-sm").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noOverflow(v.page);
    await card.scrollIntoViewIfNeeded();
    await v.page.screenshot({ path: `${SHOTS}/card-${lang}-${zoom * 100}.png` });
    expect(v.errors).toEqual([]);
    await v.ctx.close();
  }

  // ปลายทางการส่งต่อ (cc2 = เจ้าของการ์ด): ป้ายส่งต่อ + การ์ดของตัวเอง (ไม่มีปุ่มเพิ่มเพื่อน)
  const f = await open("cc2", path(ccFriend));
  const fwd = f.page.locator(".msg", { has: f.page.getByTestId("fwd-tag") }).last();
  await expect(fwd.getByTestId("contact-card")).toHaveAttribute("data-state", "ok", { timeout: 10_000 });
  await expect(fwd.getByTestId("contact-card").getByRole("button")).toHaveCount(0);
  await f.ctx.close();
});

test("หน้าโปรไฟล์เพื่อน: ปุ่มแชร์คอนแทค → เลือกห้อง → ส่ง · ตั้งค่ามีสวิตช์ให้เพื่อนแชร์คอนแทค", async () => {
  test.setTimeout(120_000);
  const { ccView, ccFriendId } = data();
  const me = await open("cc1", `/u/${ccFriendId}`, "th", 1, "[data-testid=share-contact]");
  const p = me.page;
  await p.getByTestId("share-contact").click();
  const sheet = p.getByTestId("forward-sheet");
  await expect(sheet).toContainText("แชร์คอนแทคไปที่");
  await sheet.locator(`.share-row[data-room="${ccView}"]`).click();
  await sheet.getByTestId("forward-send").click();
  await expect(p.getByRole("status")).toContainText("ส่งคอนแทคแล้ว");
  await p.screenshot({ path: `${SHOTS}/profile-th-100.png` });
  await p.goto(`${BASE}/settings/privacy`);
  await expect(p.getByTestId("contact-share")).toBeChecked();
  await p.screenshot({ path: `${SHOTS}/privacy-th-100.png`, fullPage: true });
  expect(me.errors).toEqual([]);
  await me.ctx.close();
});

test("หัวห้อง 'เห็นล่าสุด': นาฬิกาเครื่องต่างจาก server ไม่ทำให้ hydration พัง (React #418) · ขึ้นเวลาตามเครื่องหลังโหลด", async () => {
  const { ccView } = data();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 760 }, storageState: `${STATE}/cc3.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: Date.now() + 10 * 60_000 }); // เครื่องเร็วกว่า server 10 นาที (ข้ามขอบนาทีแน่นอน)
  await page.goto(`${BASE}${path(ccView)}`);
  await page.waitForSelector(".composer textarea");
  await expect(page.locator("header")).toContainText("นาที");
  expect(errors).toEqual([]);
  await ctx.close();
});
