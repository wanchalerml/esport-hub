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

/** #call-answer-silent: ย่นเวลา + ความผิดปกติของเครื่อง/หน้ารุ่นเก่า · gum = ไมค์ช้ากี่ ms · mute = หน้าไม่รู้จัก answering · lose = accept ครั้งแรกหาย (socket ตายแล้วแต่ยังดูเหมือนเปิด) · twice = accept ไปถึงสองครั้ง */
type Init = { ringMs?: number; answerMs?: number; gum?: number; mute?: boolean; lose?: boolean; twice?: boolean };
function quirks(o: Init) {
  const w = window as unknown as { __ringMs?: number; __answerMs?: number; __tracks: MediaStreamTrack[] };
  w.__ringMs = o.ringMs;
  w.__answerMs = o.answerMs;
  w.__tracks = [];
  const md = navigator.mediaDevices;
  const gum = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    if (o.gum) await new Promise((r) => setTimeout(r, o.gum));
    const s = await gum(c);
    w.__tracks.push(...s.getTracks());
    return s;
  };
  const send = WebSocket.prototype.send;
  let lost = !o.lose;
  WebSocket.prototype.send = function (this: WebSocket, ...a: Parameters<WebSocket["send"]>) {
    const d = typeof a[0] === "string" ? a[0] : "";
    if (o.mute && d.includes('"action":"answering"')) return;
    if (!lost && d.includes('"action":"accept"')) {
      lost = true;
      setTimeout(() => this.close(4000, "net"), 300);
      return;
    }
    if (o.twice && d.includes('"action":"accept"')) send.apply(this, a);
    return send.apply(this, a);
  };
  if (o.mute) {
    const base = Object.getPrototypeOf(WebSocket.prototype) as WebSocket; // WebSocket ของหน้าถูกครอบไว้แล้วใน open()
    const on = Object.getOwnPropertyDescriptor(base, "onmessage")!;
    Object.defineProperty(base, "onmessage", { ...on, set(this: WebSocket, f: (e: MessageEvent) => void) { on.set!.call(this, (e: MessageEvent) => (/"action":"(answering|accepted)"/.test(String(e.data)) ? undefined : f(e))); } });
  }
}

type W = { __rtLog: string[]; __blockRt: boolean; __rt: WebSocket[] };

async function open(who: "bg1" | "bg2", from?: string, init?: Init, stay = false) {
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
  if (init) await ctx.addInitScript(quirks, init);
  const page = await ctx.newPage();
  if (stay) {
    await page.goto(`${BASE}${from}`);
    return { ctx, page };
  }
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

// ───── #call-answer-silent (issue #277): กดรับแล้วต้องได้คุย หรือรู้ว่าทำไมไม่ติด ─────
async function ring(a: Init = {}, b: Init = {}) {
  const callee = await open("bg2", undefined, b);
  const caller = await open("bg1", undefined, a);
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  return { caller, callee, a: caller.page, b: callee.page, close: async () => (await caller.ctx.close(), await callee.ctx.close()) };
}
const answer = (p: Page) => p.getByRole("button", { name: "รับสาย" }).click();
const slowIce = (p: Page, ms: number) =>
  p.route("**/api/calls/ice**", async (r) => {
    await new Promise((x) => setTimeout(x, ms));
    await r.continue().catch(() => {});
  });
const talking = async (c: Awaited<ReturnType<typeof ring>>) => {
  await connected(c.a);
  await connected(c.b);
  await c.a.locator(".call-btn.end").click();
  await expect(c.b.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await c.close();
};

test("#call-answer-silent: กดรับตอน socket หลุด → เน็ตกลับ = คุยได้ · accept หายกลางทาง → ส่งซ้ำเอง = คุยได้ · accept ถึงสองครั้ง = สายไม่ถูกปิด", async () => {
  test.setTimeout(90_000);
  const c = await ring();
  await dropNet(c.b);
  await answer(c.b);
  await expect(c.b.getByTestId("call-status")).toContainText("รับสายแล้ว กำลังต่อ…");
  await c.b.waitForTimeout(2500);
  await restoreNet(c.b);
  await talking(c);
  const d = await ring({}, { lose: true });
  await answer(d.b);
  await talking(d);
  const e = await ring({}, { twice: true });
  await answer(e.b);
  await talking(e);
});

test("#call-answer-silent: ไมค์ช้า / เส้นทางช้า เกินเวลาที่คนโทรรอ = คนโทรเห็นว่ารับแล้ว ไม่วางเอง → คุยได้", async () => {
  test.setTimeout(90_000);
  for (const slow of ["ice", "gum"] as const) {
    const c = await ring({ ringMs: 4000 }, slow === "gum" ? { gum: 7000 } : {});
    if (slow === "ice") await slowIce(c.b, 7000);
    await answer(c.b);
    await expect(c.a.getByTestId("call-status"), slow).toContainText("รับสายแล้ว กำลังต่อ…", { timeout: 3000 });
    // error ของข้อความแชทระหว่างกำลังต่อ (พิมพ์รัว) = สายไม่จบ
    for (const p of [c.a, c.b])
      await p.evaluate(() => {
        const ws = (window as unknown as W).__rt.at(-1)!;
        for (const code of ["rate_limited", "call_not_allowed", "no_call"]) ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ t: "error", code, nonce: "n1" }) }));
      });
    await c.a.waitForTimeout(5000); // เลยเวลาเรียกแล้ว
    await expect(c.a.locator(".call-overlay"), slow).toBeVisible();
    await talking(c);
  }
});

test("#call-answer-silent: คนโทรวางก่อนต่อติด = บอกเหตุ + ปุ่มโทรกลับ ไม่ฟื้นสาย ไม่เปิดไมค์ค้าง · เตรียมไม่ทันเพดาน = จบทั้งสองฝั่ง", async () => {
  test.setTimeout(90_000);
  const c = await ring({}, { gum: 3000 });
  await answer(c.b);
  await expect(c.a.getByTestId("call-status")).toContainText("รับสายแล้ว");
  await c.a.locator(".call-btn.end").click();
  await expect(c.b.getByTestId("call-ended")).toContainText("สายนี้จบก่อนต่อติด", { timeout: 5000 });
  await c.b.waitForTimeout(3500); // ไมค์เพิ่งได้มาหลังสายจบ
  await expect(c.b.locator(".call-overlay")).toHaveCount(0);
  await expect(c.a.locator(".call-overlay")).toHaveCount(0);
  expect(await c.b.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.map((t) => t.readyState))).toEqual(["ended"]);
  const redial = c.b.getByTestId("call-redial");
  expect((await redial.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  if (process.env.OUT) await c.b.screenshot({ path: `${process.env.OUT}/late.png` });
  await redial.click();
  await expect(c.a.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await c.b.locator(".call-btn.end").click();
  await expect(c.a.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await c.close();

  const d = await ring({ answerMs: 1000 }, { answerMs: 2500 });
  await slowIce(d.b, 30_000);
  await answer(d.b);
  if (process.env.OUT) {
    await expect(d.a.getByTestId("call-status")).toContainText("รับสายแล้ว");
    await d.a.screenshot({ path: `${process.env.OUT}/a.png` });
    await d.b.screenshot({ path: `${process.env.OUT}/b.png` });
  }
  await expect(d.b.getByTestId("call-ended")).toContainText("สายนี้จบก่อนต่อติด", { timeout: 6000 });
  await expect(d.a.locator(".call-overlay")).toHaveCount(0, { timeout: 3000 });
  await d.close();
});

test("#call-answer-silent: หน้ารุ่นเก่าคู่กับหน้าใหม่ (สลับฝั่ง) = รับสายได้เหมือนเดิม", async () => {
  test.setTimeout(90_000);
  for (const old of ["caller", "callee"] as const) {
    const c = await ring(old === "caller" ? { mute: true } : {}, old === "callee" ? { mute: true } : {});
    await answer(c.b);
    await talking(c);
  }
});

test("#call-answer-silent: รับจากจอสายเข้าหน้าอื่น (?answer=) แล้วเส้นทางช้า = ยังต่อติด", async () => {
  test.setTimeout(60_000);
  const callee = await open("bg2", "/home", undefined, true);
  await slowIce(callee.page, 7000);
  const caller = await open("bg1", undefined, { ringMs: 5000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await callee.page.getByRole("button", { name: "รับ", exact: true }).or(callee.page.getByRole("button", { name: "รับสาย" })).first().click({ timeout: 10_000 });
  await expect(caller.page.getByTestId("call-status")).toContainText("รับสายแล้ว", { timeout: 5000 });
  await connected(caller.page);
  await connected(callee.page);
  await callee.page.locator(".call-btn.end").click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});
