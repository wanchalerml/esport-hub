/**
 * #esport-call-offline: สายถึงคนที่เปิดห้องอยู่ / อยู่หน้าอื่น / แอปพักหลัง · การ์ดสายที่ไม่ได้รับ · สถานะออนไลน์ของคู่สนทนา
 * Chromium + กล้อง/ไมค์จำลอง (state ร่วม → serial)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page, type WebSocket } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-offline";
test.describe.configure({ mode: "serial" });
// คู่โทรแยก (ton ↔ mint) ไม่ชนกับเทสต์อื่นที่เปิด DM nok↔ton พร้อมกัน
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { callDm: string }).callDm)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + state ร่วม — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "mint" | "ton", path: string, opts: { width?: number; locale?: string; bgMs?: number; clock?: boolean } = {}) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: opts.width ?? 384, height: 830 },
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
  });
  await ctx.addCookies([{ name: "lang", value: opts.locale ?? "th", url: BASE }]);
  if (opts.bgMs) await ctx.addInitScript((ms) => ((window as unknown as { __bgCloseMs: number }).__bgCloseMs = ms), opts.bgMs);
  const page = await ctx.newPage();
  const sockets: WebSocket[] = [];
  page.on("websocket", (w) => sockets.push(w));
  if (opts.clock) await page.clock.install();
  await page.goto(`${BASE}${path}`);
  return { ctx, page, sockets };
}
const inRoom = async (p: Page) => {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
};
const callBtn = (p: Page) => p.locator(".app-top button.ibtn-accent").first();

test("ทั้งสองฝั่งเปิดห้อง: หัวแชทบอก 'ออนไลน์' · สายเด้งทันที · ปฏิเสธ = การ์ดทั้งสองฝั่ง", async () => {
  const callee = await open("mint", dmPath());
  await inRoom(callee.page);
  const caller = await open("ton", dmPath());
  await inRoom(caller.page);
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์");
  await expect(caller.page.locator(".app-top .badge")).toHaveCount(0); // ไม่มี "1 ออนไลน์" ที่นับตัวเอง
  await caller.page.screenshot({ path: `${SHOTS}/header-online-384.png` });
  await callBtn(caller.page).click();
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า");
  await expect(caller.page.locator(".call-ring-note")).toHaveCount(0);
  await callee.page.getByRole("button", { name: "ปฏิเสธ" }).click();
  await expect(caller.page.locator(".call-card").last()).toContainText("อีกฝ่ายปฏิเสธสาย");
  await expect(callee.page.locator(".call-card").last()).toContainText("คุณปฏิเสธสาย");
  await caller.page.screenshot({ path: `${SHOTS}/declined-card-384.png` });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("คู่สายอยู่หน้าอื่น (รายการแชท): จอสายเข้าเต็มจอเด้งทันที (realtime) → รับ = เข้าสายเลยไม่ต้องกดซ้ำ", async () => {
  const callee = await open("mint", "/home");
  await callee.page.waitForLoadState("domcontentloaded");
  await callee.page.waitForTimeout(1500); // realtime (UserHub) ต่อแล้ว
  const caller = await open("ton", dmPath());
  await inRoom(caller.page);
  // #presence-status: ออนไลน์ = แอปอยู่บนจอ ≤ 2 นาที (ไม่ใช่แค่อยู่ห้องเดียวกัน) → อยู่หน้าอื่นของแอป = ออนไลน์
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์");
  await callBtn(caller.page).click();
  // อีกฝ่ายเปิดแอปอยู่ (หน้าอื่น) = ไม่ขึ้น "ยังไม่ได้เปิดแอป"
  const ring = callee.page.locator(".ring-screen");
  await expect(ring).toContainText("Ton", { timeout: 5000 });
  await expect(caller.page.locator(".call-ring-note")).toHaveCount(0);
  await callee.page.screenshot({ path: `${SHOTS}/incoming-bar-384.png` });
  await ring.locator(".call-btn.ok").click();
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("คู่สายปิดแอป: ฝั่งโทรเห็น 'ยังไม่ได้เปิดแอป'", async () => {
  const caller = await open("ton", dmPath());
  await inRoom(caller.page);
  await callBtn(caller.page).click();
  await expect(caller.page.locator(".call-ring-note")).toContainText("ยังไม่ได้เปิดแอป");
  await caller.page.screenshot({ path: `${SHOTS}/ringing-not-open-384.png` });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("ไม่มีผู้รับภายใน 30 วิ → วางเอง + การ์ด 'สายที่ไม่ได้รับ' พร้อมปุ่มโทรกลับ", async () => {
  test.setTimeout(120_000);
  const caller = await open("ton", dmPath());
  await inRoom(caller.page);
  await callBtn(caller.page).click();
  await expect(caller.page.locator(".call-overlay")).toBeVisible();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 40_000 });
  await expect(caller.page.locator(".call-card").last()).toContainText("โทรแล้วไม่มีผู้รับสาย");
  const callee = await open("mint", dmPath());
  await inRoom(callee.page);
  const card = callee.page.locator(".call-card").last();
  await expect(card).toContainText("สายที่ไม่ได้รับ");
  await expect(card.getByRole("button", { name: /โทรกลับ/ })).toBeVisible();
  expect(await callee.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await callee.page.screenshot({ path: `${SHOTS}/missed-card-384.png` });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("แอปพักหลัง → เกิน 2 นาทีไม่นับออนไลน์ (หัวแชทเปลี่ยนเป็นเห็นล่าสุด) · กลับมา = ออนไลน์ทันที", async () => {
  const callee = await open("mint", dmPath(), { bgMs: 800 });
  await inRoom(callee.page);
  const caller = await open("ton", dmPath(), { clock: true });
  await inRoom(caller.page);
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์");
  const setVis = (v: "hidden" | "visible") =>
    callee.page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }, v);
  // #presence-status: เกณฑ์เดียวทุกจุด = เห็นบนจอภายใน 2 นาที → พักแอปแล้วยังออนไลน์จนครบ 2 นาที
  const room = caller.sockets.find((w) => w.url().includes("/chat/api/rt/"))!;
  const left = room.waitForEvent("framereceived", (f) => {
    const m = JSON.parse(String(f.payload)) as { t: string; online?: string[] };
    return m.t === "presence" && m.online!.length === 1; // เหลือแต่ผู้โทร = คู่สายพักแอปแล้ว
  });
  await setVis("hidden");
  await left;
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์");
  await caller.page.clock.fastForward("03:00");
  await expect(caller.page.locator(".peer-status")).toContainText("เห็นล่าสุด", { timeout: 10_000 });
  await caller.page.screenshot({ path: `${SHOTS}/header-last-seen-384.png` });
  await setVis("visible");
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  for (const width of [384, 1366]) {
    test(`หัวแชทสถานะคู่สนทนาไม่ล้นจอ ${width}px ${locale}`, async () => {
      const s = await open("ton", dmPath(), { width, locale });
      await inRoom(s.page);
      await expect(s.page.locator(".peer-status")).toBeVisible();
      expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (width === 384) await s.page.screenshot({ path: `${SHOTS}/${locale}-384.png` });
      await s.ctx.close();
    });
  }
}
