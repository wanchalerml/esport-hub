/**
 * #call-bg-keep (issue #197): จอดับ/สลับแอประหว่างสาย = สายไม่หลุด
 * - กำลังโทร = หน้าห้องไม่ปิด WebSocket เพราะอยู่พื้นหลัง (เดิมปิดที่ 60 วิ → DO จบสาย) · สายจบขณะยังอยู่พื้นหลัง = ปิดตามเดิม
 * - socket หลุดจริง (เน็ตสะดุด/OS ตัด) = อีกฝั่งเห็น "กำลังเชื่อมต่อใหม่" · กลับมาใน 30 วิ = สายเดิม · เกิน = จบทั้งสองฝั่ง
 * Chromium + ไมค์/กล้องจำลอง · คู่ bg1 → bg2 (serial)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { bgDm: string }).bgDm)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (ไมค์จำลอง) — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

type W = { __rtLog: string[]; __blockRt: boolean; __rt: WebSocket[] };

async function open(who: "bg1" | "bg2") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  // พื้นหลัง 800ms = ปิด socket (ของจริง 60 วิ) · บันทึกเปิด/ปิด socket ของห้อง · __blockRt = จำลองเน็ตหลุด (ต่อห้องไม่ได้)
  await ctx.addInitScript(() => {
    const w = window as unknown as W & { __bgCloseMs: number };
    w.__bgCloseMs = 800;
    w.__rtLog = [];
    w.__blockRt = false;
    w.__rt = [];
    const Base = window.WebSocket;
    window.WebSocket = class extends Base {
      constructor(url: string | URL, protocols?: string | string[]) {
        const u = String(url);
        const rt = u.includes("/api/rt/");
        super(rt && w.__blockRt ? u.replace("/api/rt/", "/api/rt-offline/") : u, protocols); // 404 = ต่อไม่ติดทันที
        if (rt) {
          w.__rt.push(this);
          this.addEventListener("open", () => w.__rtLog.push("open"));
          this.addEventListener("close", () => w.__rtLog.push("close"));
        }
      }
    };
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${dmPath()}`);
  await page.waitForSelector(".composer textarea");
  await page.waitForFunction(() => (window as unknown as W).__rtLog.includes("open"));
  return { ctx, page };
}
const setVis = (p: Page, v: "hidden" | "visible") =>
  p.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, v);
const log = (p: Page) => p.evaluate(() => (window as unknown as W).__rtLog.join(","));
const connected = (p: Page) => expect(p.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 20_000 });

async function startCall() {
  const callee = await open("bg2");
  const caller = await open("bg1");
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await callee.page.getByRole("button", { name: "รับสาย" }).click();
  await connected(caller.page);
  await connected(callee.page);
  return { caller, callee };
}
/** จำลองเน็ตหลุด: ปิด socket ของห้องที่เปิดอยู่ + ต่อใหม่ไม่ได้จนกว่าจะปลด */
const dropNet = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as W;
    w.__blockRt = true;
    for (const s of w.__rt) if (s.readyState === WebSocket.OPEN) s.close(4000, "net");
  });
const restoreNet = (p: Page) => p.evaluate(() => ((window as unknown as W).__blockRt = false));

test("อยู่พื้นหลังเกินเวลาปิด socket ระหว่างสาย = สายยังอยู่ทั้งสองทิศ · วางแล้ว (ยังอยู่พื้นหลัง) = socket ปิดตามเดิม", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall();
  // ทิศ 1: คนรับจอดับ 4 วิ (5 เท่าของเวลาปิด) → socket ไม่ปิด · สายอยู่
  await setVis(callee.page, "hidden");
  await callee.page.waitForTimeout(4000);
  expect(await log(callee.page)).toBe("open");
  await expect(caller.page.locator(".call-overlay")).toBeVisible();
  await expect(caller.page.getByTestId("call-peer-away")).toHaveCount(0);
  // ทิศ 2: คนโทรจอดับด้วย 4 วิ
  await setVis(caller.page, "hidden");
  await caller.page.waitForTimeout(4000);
  expect(await log(caller.page)).toBe("open");
  await setVis(caller.page, "visible");
  await connected(caller.page);
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
  // คนโทรวางขณะคนรับยังอยู่พื้นหลัง → หน้าคนรับปิดสาย แล้วนับเวลาปิด socket ใหม่ (800ms) → ปิด
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => log(callee.page), { timeout: 5000 }).toBe("open,close");
  // กลับมา = ต่อใหม่ทันที
  await setVis(callee.page, "visible");
  await expect.poll(() => log(callee.page), { timeout: 5000 }).toBe("open,close,open");
  await caller.ctx.close();
  await callee.ctx.close();
});

test("socket หลุด 10 วิแล้วกลับ = สายเดิม · ระหว่างหลุดอีกฝั่งเห็น 'กำลังเชื่อมต่อใหม่'", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall();
  await dropNet(callee.page);
  await expect(caller.page.getByTestId("call-peer-away")).toHaveText("กำลังเชื่อมต่อใหม่…", { timeout: 5000 });
  await caller.page.waitForTimeout(10_000);
  await expect(caller.page.locator(".call-overlay")).toBeVisible();
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
  await restoreNet(callee.page);
  await expect.poll(() => log(callee.page), { timeout: 10_000 }).toMatch(/open$/);
  await expect(caller.page.getByTestId("call-peer-away")).toHaveCount(0, { timeout: 10_000 });
  await connected(caller.page);
  await connected(callee.page);
  // สายเดิมยังวางได้ตามปกติ (server ยังรู้จักสายนี้)
  await callee.page.locator(".call-btn.end").click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("กดวางตอน socket หลุด = ส่งคำสั่งวางทันทีที่เน็ตกลับ · อีกฝั่งจบภายใน 3 วิ (ไม่รอ 30 วิ)", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall();
  await dropNet(callee.page);
  await expect(caller.page.getByTestId("call-peer-away")).toBeVisible({ timeout: 5000 });
  await callee.page.waitForTimeout(1500);
  await callee.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0);
  await callee.page.waitForTimeout(2000);
  await expect(caller.page.locator(".call-overlay")).toBeVisible(); // ยังไม่มีทางรู้ (เน็ตคนวางยังหลุด)
  const back = Date.now();
  await restoreNet(callee.page);
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 3000 });
  expect(Date.now() - back).toBeLessThan(3000);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("socket หลุดเกิน 30 วิ = จบทั้งสองฝั่ง (ฝั่งที่หลุดต่อกลับมาแล้วปิดสายตาม)", async () => {
  test.setTimeout(120_000);
  const { caller, callee } = await startCall();
  await dropNet(callee.page);
  await expect(caller.page.getByTestId("call-peer-away")).toBeVisible({ timeout: 5000 });
  await caller.page.waitForTimeout(25_000);
  await expect(caller.page.locator(".call-overlay")).toBeVisible(); // ยังไม่ครบ 30 วิ
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 15_000 });
  await restoreNet(callee.page);
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 15_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});
