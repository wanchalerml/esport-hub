// #presence-status (superapp-66): จุดเขียว #A3E635 ขอบสีพื้น มุม Avatar — รายการแชท DM · เพื่อน · สมาชิกกลุ่ม · หัวห้อง
// ออนไลน์ = แอปอยู่บนจอ ≤ 2 นาที (last_seen_at แหล่งเดียว) · ไม่ใช่เพื่อน/บล็อก/ซ่อน = ไม่เห็น · เด็กค่าเริ่มซ่อน · 360 / 1280
// สถานะ/การซ่อนเป็นของบัญชี → บัญชีแยกต่อเบราว์เซอร์ (pra/prb/prc-<browser>) และรันเรียงในไฟล์นี้
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const STATE = ".e2e/state";
const SHOTS = "docs/review/presence-status";
const SCREENS = [
  { w: 360, h: 800, touch: true },
  { w: 1280, h: 800, touch: false },
];
type Pres = { dm: string; group: string; a: string; b: string; c: string };
const data = (br: string) => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { presence: Record<string, Pres> }).presence[br];
const roomUrl = (room: string) => `/chat/c/${encodeURIComponent(room)}`;

async function open(browser: Browser, who: "a" | "b" | "c", br: string, s: (typeof SCREENS)[number]) {
  const ctx = await browser.newContext({ storageState: `${STATE}/pr${who}-${br}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
  return { ctx, page: await ctx.newPage() };
}
/** เปิดแอปบนจอ → hub ต่อ (server เขียนเห็นล่าสุดก่อนตอบ upgrade) → ได้ "hello" = เขียนแล้ว */
async function beHere(page: Page) {
  const hello = page.waitForEvent("websocket", (w) => w.url().includes("/chat/api/hub")).then((w) => w.waitForEvent("framereceived", (f) => String(f.payload).includes('"hello"')));
  await page.goto("/chat/friends");
  await hello;
}
async function privacy(page: Page, show: boolean) {
  await page.evaluate(async (show) => {
    const csrf = decodeURIComponent(document.cookie.match(/(?:^|; )__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
    const r = await fetch("/chat/api/me/privacy", { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ show_online: show }) });
    if (!r.ok) throw new Error(`privacy ${r.status}`);
  }, show);
}
const rowOf = (page: Page, room: string) => page.locator(".chatrow-wrap", { has: page.locator(`a[href$="${roomUrl(room).slice(5)}"]`) });
const friendRow = (page: Page, name: RegExp) => page.locator(".person", { hasText: name }).first();

for (const s of SCREENS) {
  test.describe(`${s.w}px`, () => {
    test("ออนไลน์: จุดเขียวมุมรูป รายการแชท/เพื่อน/สมาชิกกลุ่ม/หัวห้อง · เด็กค่าเริ่มซ่อน (ไม่มีจุด)", async ({ browser, browserName }) => {
      const d = data(browserName);
      const B = await open(browser, "b", browserName, s);
      const C = await open(browser, "c", browserName, s);
      await beHere(B.page);
      await beHere(C.page);
      const A = await open(browser, "a", browserName, s);
      const page = A.page;
      mkdirSync(SHOTS, { recursive: true });

      // รายการแชท: DM กับ B มีจุด · กลุ่มไม่มี
      await page.goto("/chat/home");
      const dot = rowOf(page, d.dm).getByTestId("presence-dot");
      await expect(dot).toBeVisible();
      await expect(dot).toHaveAttribute("aria-label", new RegExp(`Pres B ${browserName}`));
      await expect(dot).toHaveCSS("background-color", "rgb(163, 230, 53)");
      // มุมขวาล่างของรูป · ขอบสีพื้น
      const av = (await dot.locator("xpath=..").boundingBox())!;
      const db = (await dot.boundingBox())!;
      expect(db.x + db.width).toBeGreaterThan(av.x + av.width - 4);
      expect(db.y + db.height).toBeGreaterThan(av.y + av.height - 4);
      expect(await dot.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
      await expect(rowOf(page, d.group)).toBeVisible();
      await expect(rowOf(page, d.group).getByTestId("presence-dot")).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/chats-online-${s.w}.png` });

      // เพื่อน: B มีจุด · วัยรุ่น (ค่าเริ่มซ่อน) ไม่มีแม้เปิดแอปอยู่
      await page.goto("/chat/friends");
      await expect(friendRow(page, new RegExp(`Pres B ${browserName}`)).getByTestId("presence-dot")).toBeVisible();
      await expect(friendRow(page, new RegExp(`Pres Teen ${browserName}`))).toBeVisible();
      await expect(friendRow(page, new RegExp(`Pres Teen ${browserName}`)).getByTestId("presence-dot")).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/friends-${s.w}.png` });

      // หัวห้อง DM: จุด + "ออนไลน์"
      await page.goto(roomUrl(d.dm));
      const hd = page.locator(".app-top .room-peer").getByTestId("presence-dot");
      await expect(hd).toBeVisible();
      await expect(page.locator(".peer-status")).toHaveText("ออนไลน์");
      // หัวห้องพื้น navy → ขอบจุดเป็น navy (ไม่ใช่สีพื้นหน้า)
      expect(await hd.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(10, 16, 32)"); // --navy #0A1020
      await page.screenshot({ path: `${SHOTS}/room-online-${s.w}.png` });

      // สมาชิกกลุ่ม (เมนู ⋯ → สมาชิก): B มีจุด · วัยรุ่นไม่มี
      await page.goto(roomUrl(d.group));
      await page.getByRole("button", { name: "เพิ่มเติม", exact: true }).first().click();
      await page.getByRole("menuitem", { name: "สมาชิกกลุ่ม" }).click();
      await expect(friendRow(page, new RegExp(`Pres B ${browserName}`)).getByTestId("presence-dot")).toBeVisible();
      await expect(friendRow(page, new RegExp(`Pres Teen ${browserName}`)).getByTestId("presence-dot")).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/group-members-${s.w}.png` });
      for (const x of [A, B, C]) await x.ctx.close();
    });

    test("ออฟไลน์: เกิน 2 นาทีจุดหายเอง (ไม่ต้องโหลดใหม่) · หัวห้องเปลี่ยนเป็นเห็นล่าสุด", async ({ browser, browserName }) => {
      const d = data(browserName);
      const B = await open(browser, "b", browserName, s);
      await beHere(B.page);
      await B.ctx.close(); // B ปิดแอป
      const A = await open(browser, "a", browserName, s);
      const page = A.page;
      await page.clock.install();
      // ข้อความ "ออนไลน์" มาจาก SSR ก่อน hydrate — รอ socket ห้องเปิด (effect ชุดเดียวกับตัวนับเวลา) ก่อนเลื่อนนาฬิกา
      const sock = page.waitForEvent("websocket", (w) => w.url().includes("/chat/api/rt/"));
      await page.goto(roomUrl(d.dm));
      await sock;
      await expect(page.locator(".peer-status")).toHaveText("ออนไลน์");
      await page.clock.fastForward("03:00");
      await expect(page.locator(".app-top .room-peer").getByTestId("presence-dot")).toHaveCount(0);
      await expect(page.locator(".peer-status")).toContainText("เห็นล่าสุด");
      await page.screenshot({ path: `${SHOTS}/room-offline-${s.w}.png` });
      await A.ctx.close();
    });

    test("ซ่อน: อีกฝ่ายซ่อน = ไม่เห็น · ซ่อนของตัวเอง = ไม่เห็นของคนอื่น", async ({ browser, browserName }) => {
      const d = data(browserName);
      const B = await open(browser, "b", browserName, s);
      const A = await open(browser, "a", browserName, s);
      await beHere(B.page);
      try {
        await privacy(B.page, false);
        await A.page.goto("/chat/home");
        await expect(rowOf(A.page, d.dm)).toBeVisible();
        await expect(rowOf(A.page, d.dm).getByTestId("presence-dot")).toHaveCount(0);
        await A.page.goto(roomUrl(d.dm));
        await expect(A.page.locator(".peer-status")).toHaveCount(0);
        await A.page.screenshot({ path: `${SHOTS}/room-hidden-${s.w}.png` });
        // B เปิดกลับ · A ซ่อนของตัวเอง → A ไม่เห็น B
        await privacy(B.page, true);
        await A.page.goto("/chat/home");
        await expect(rowOf(A.page, d.dm).getByTestId("presence-dot")).toBeVisible();
        await privacy(A.page, false);
        await A.page.reload();
        await expect(rowOf(A.page, d.dm)).toBeVisible();
        await expect(rowOf(A.page, d.dm).getByTestId("presence-dot")).toHaveCount(0);
      } finally {
        await privacy(B.page, true).catch(() => {});
        await privacy(A.page, true).catch(() => {});
        await A.ctx.close();
        await B.ctx.close();
      }
    });
  });
}
