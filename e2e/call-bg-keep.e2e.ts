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

async function open(who: "bg1" | "bg2", from?: string) {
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
  if (from) await page.goto(`${BASE}${from}`);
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

async function startCall(from?: string) {
  const callee = await open("bg2", from);
  const caller = await open("bg1", from);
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

// ---- #call-bg-keep-fix2: กดย้อนกลับระหว่างสาย / ออกจากหน้าโดยตั้งใจ ----
const inRoom = (p: Page) => expect.poll(() => decodeURIComponent(new URL(p.url()).pathname)).toContain("/c/dm:");

test("ในสาย กดย้อนกลับ 1 ครั้งและ 3 ครั้งติด = อยู่หน้าเดิม สายยังอยู่ทั้งสองฝั่ง · ขึ้น 'กำลังโทรอยู่' · วางแล้วย้อนกลับ = กลับรายการแชทครั้งเดียว", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall("/home");
  // #call-minimize: ครั้งแรก (จอโทรเต็ม) = ย่อจอ · ย่อแล้ว = กติกาเดิม ขึ้นข้อความ
  await callee.page.goBack();
  await expect(callee.page.getByTestId("call-mini")).toBeVisible();
  await expect(callee.page.getByTestId("call-back-note")).toHaveCount(0);
  await callee.page.goBack();
  await expect(callee.page.getByTestId("call-back-note")).toHaveText("กำลังโทรอยู่ กดวางสายเพื่อจบ");
  await inRoom(callee.page);
  // กดติดกัน 3 ครั้ง: แต่ละครั้งรอสัญญาณจริงว่าหน้ารับย้อนกลับครั้งก่อนแล้ว (ขั้นของสายกลับมาอยู่บนสุด) —
  // goBack ของ Playwright คืนตอน commit ก่อนหน้าได้ประมวล popstate ซึ่งปุ่มจริงไม่เกิด
  const guarded = (p: Page) => p.waitForFunction(() => !!(history.state as { __arenaCall?: string } | null)?.__arenaCall);
  await guarded(caller.page);
  for (let i = 0; i < 3; i++) {
    await caller.page.goBack();
    await guarded(caller.page);
  }
  await inRoom(caller.page);
  await callee.page.waitForTimeout(1500);
  await connected(caller.page);
  await connected(callee.page);
  await expect(caller.page.getByTestId("call-peer-away")).toHaveCount(0);
  await expect(callee.page.getByTestId("call-peer-away")).toHaveCount(0);
  // วาง → ขั้นที่เพิ่มถูกถอยออก → ย้อนกลับครั้งเดียว = รายการแชท
  await caller.page.getByTestId("call-mini-end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await caller.page.waitForTimeout(500);
  await caller.page.goBack();
  await expect.poll(() => new URL(caller.page.url()).pathname).toMatch(/\/home$/);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ในสาย เปลี่ยนหน้าในแอป (ปุ่ม ← ของหัวห้อง) = สายตามไป (#call-stay) · วางจากหน้านั้น = อีกฝั่งจบ ≤ 3 วิ", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall();
  await callee.page.goBack({ waitUntil: "commit" }).catch(() => {}); // จอเต็ม = ย่อ
  await expect(callee.page.getByTestId("call-mini")).toBeVisible();
  await callee.page.locator(".app-top a.back").click();
  await expect.poll(() => callee.page.url()).not.toContain("/c/");
  await callee.page.waitForTimeout(1500);
  await expect(caller.page.locator(".call-overlay")).toBeVisible();
  await expect(caller.page.getByTestId("call-peer-away")).toHaveCount(0);
  const t = Date.now();
  await callee.page.getByTestId("call-mini-end").click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 3000 });
  expect(Date.now() - t).toBeLessThan(3500);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ในสาย ปิดหน้า = วางสายก่อนปิด · อีกฝั่งจบ ≤ 3 วิ", async () => {
  test.setTimeout(90_000);
  const { caller, callee } = await startCall();
  const t = Date.now();
  await callee.page.close({ runBeforeUnload: true });
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 3000 });
  expect(Date.now() - t).toBeLessThan(3500);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("รับสายจากจอสายเข้าหน้าอื่น (?answer=) แล้วกดย้อนกลับ = สายยังอยู่", async () => {
  test.setTimeout(90_000);
  const ctxC = await open("bg2");
  await ctxC.page.goto(`${BASE}/home`);
  await ctxC.page.waitForTimeout(1500); // realtime (UserHub) ต่อแล้ว
  const caller = await open("bg1");
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const ring = ctxC.page.locator(".ring-screen");
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await ring.locator(".call-btn.ok").click();
  await connected(caller.page);
  await connected(ctxC.page);
  await ctxC.page.goBack(); // จอโทรเต็ม = ย่อจอ (#call-minimize)
  await expect(ctxC.page.getByTestId("call-mini")).toBeVisible();
  await ctxC.page.goBack();
  await expect(ctxC.page.getByTestId("call-back-note")).toBeVisible();
  await inRoom(ctxC.page);
  await ctxC.page.waitForTimeout(1500);
  await connected(caller.page);
  await connected(ctxC.page);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await ctxC.ctx.close();
});

const arenaBack = (p: Page) => p.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.() ?? "missing");

test("ระหว่างสาย __arenaBack() = background (แอปพับ) · เปิดรูประหว่างสาย = handled (ปิดรูป) แล้วครั้งถัดไป background · ย้อนกลับของเบราว์เซอร์ปิดรูปก่อน สายอยู่ต่อ", async () => {
  test.setTimeout(120_000);
  // รูปในห้อง (ครั้งแรกเท่านั้น)
  const prep = await open("bg2");
  if ((await prep.page.locator(".msg img.att").count()) === 0) {
    const png = Buffer.from(
      await prep.page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 400;
        c.height = 300;
        const g = c.getContext("2d")!;
        g.fillStyle = "#36a";
        g.fillRect(0, 0, 400, 300);
        return c.toDataURL("image/png").split(",")[1];
      }),
      "base64",
    );
    const up = prep.page.waitForResponse((r) => r.url().includes("/chat/api/upload"));
    await prep.page.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "bg.png", mimeType: "image/png", buffer: png });
    await prep.page.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
    expect((await up).status()).toBe(201);
    await expect(prep.page.locator(".msg img.att").first()).toBeVisible({ timeout: 10_000 });
  }
  await prep.ctx.close();
  const { caller, callee } = await startCall();
  for (const p of [callee.page, caller.page]) {
    expect(await arenaBack(p)).toBe("handled"); // จอโทรเต็ม = ย่อจอ (#call-minimize)
    await expect(p.getByTestId("call-mini")).toBeVisible();
    expect(await arenaBack(p)).toBe("background");
  }
  // แตะรูปในแชท (อยู่ใต้จอสาย → กดผ่าน DOM)
  const openPhoto = () => callee.page.evaluate(() => (document.querySelectorAll('[data-testid="photo-thumb"]')[0] as HTMLElement).click());
  await openPhoto();
  await expect(callee.page.getByTestId("photo-viewer")).toBeVisible();
  expect(await arenaBack(callee.page)).toBe("handled");
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  expect(await arenaBack(callee.page)).toBe("background");
  // ย้อนกลับของเบราว์เซอร์: รูปปิดก่อน · ครั้งถัดไป = ขึ้น "กำลังโทรอยู่" · สายอยู่ต่อ
  await callee.page.waitForTimeout(500);
  await openPhoto();
  await expect(callee.page.getByTestId("photo-viewer")).toBeVisible();
  await callee.page.goBack();
  await expect(callee.page.getByTestId("photo-viewer")).toHaveCount(0);
  await expect(callee.page.getByTestId("call-back-note")).toHaveCount(0);
  await callee.page.goBack();
  await expect(callee.page.getByTestId("call-back-note")).toBeVisible();
  await inRoom(callee.page);
  await connected(callee.page);
  await connected(caller.page);
  await caller.page.getByTestId("call-mini-end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await caller.ctx.close();
  await callee.ctx.close();
});
