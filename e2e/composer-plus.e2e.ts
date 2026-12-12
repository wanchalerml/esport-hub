// #chat-composer-plus (Kelvin 23:04): ซ้ายช่องพิมพ์ = ปุ่ม + (แผ่นรวม ถ่ายรูป · คลังรูป · ไฟล์ · สติกเกอร์ · ตำแหน่ง) + 2 ปุ่มใช้บ่อย
// แชร์ตำแหน่ง: ขอสิทธิ์ตอนกด → แผ่นยืนยัน (แผนที่เล็ก + ±m) → ส่งครั้งเดียว → การ์ดแผนที่ + ปุ่มเปิดแผนที่ · ปิดสิทธิ์ = บอกวิธีเปิด
// บัญชีแยกต่อเบราว์เซอร์ (cp-<browser>) · รันเรียงในไฟล์ (ปุ่มใช้บ่อยนับต่อบัญชี) · geolocation จำลอง · tile แผนที่จำลอง (ไม่ออกเน็ต)
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const STATE = ".e2e/state";
const SHOTS = "docs/review/composer-plus";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { composer: Record<string, string> };
const VIENTIANE = { latitude: 17.9757123, longitude: 102.6331987, accuracy: 12 };
// tile จำลอง PNG 1×1 (CRC ถูกต้อง — Firefox ไม่ยอมถอดรูปที่ CRC ผิด → onError ซ่อน tile)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4/+zlfwAJBAOuyVwlwQAAAABJRU5ErkJggg==", "base64");

async function open(browser: Browser, browserName: string, w: number, h: number, opts: { geo?: boolean; denied?: boolean } = {}) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: w, height: h },
    storageState: `${STATE}/cp-${browserName}.json`,
    ...(opts.geo ? { geolocation: VIENTIANE, permissions: ["geolocation"] } : {}),
  });
  if (opts.denied)
    await ctx.addInitScript(() => {
      const deny = (_ok: PositionCallback, err?: PositionErrorCallback | null) => err?.({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "denied" } as GeolocationPositionError);
      Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: deny, watchPosition: () => 0, clearWatch: () => {} }, configurable: true });
    });
  const page = await ctx.newPage();
  await page.route("**/api/map/tile/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await page.goto(`/chat/c/${encodeURIComponent(data().composer[browserName])}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page };
}

async function expectTarget(page: Page, sel: string, min = 44, block: ScrollLogicalPosition = "start") {
  const b = page.locator(sel);
  await expect(b).toBeVisible();
  // แผ่นเลื่อนได้ (ตัวอักษรใหญ่) · แถบปุ่มล่าง sticky → เลื่อนปุ่มขึ้นบนสุดของแผ่น
  await b.evaluate((el, blk) => el.scrollIntoView({ block: blk }), block);
  const r = (await b.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(r.height, `${sel} สูง`).toBeGreaterThanOrEqual(min);
  expect(r.width, `${sel} กว้าง`).toBeGreaterThanOrEqual(min);
  expect(r.x).toBeGreaterThanOrEqual(-0.5);
  expect(r.x + r.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(r.y + r.height).toBeLessThanOrEqual(vp.height + 0.5);
  // กดได้จริง: จุดกลางเป็นปุ่มนั้น (ไม่โดนแถบ sticky หรืออะไรบัง)
  const hit = await b.evaluate((el, [x, y]) => {
    const at = document.elementFromPoint(x, y);
    return !!at && (at === el || el.contains(at));
  }, [r.x + r.width / 2, r.y + Math.min(r.height / 2, 22)]);
  expect(hit, `${sel} ถูกบัง`).toBe(true);
}

const rowIds = (page: Page) => page.locator("[data-testid=plus-sheet] [role=menuitem]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!));
const quickOrder = (page: Page) => page.locator(".composer form .quick-btn").evaluateAll((els) => els.map((e) => e.getAttribute("data-quick")));

test("บัญชีใหม่: + แล้วตามด้วย กล้อง + สติกเกอร์ · ไมค์ขวาคงเดิม · ไม่มีปุ่มคลิป/สติกเกอร์เดี่ยวเกิน", async ({ browser, browserName }, info) => {
  const { ctx, page } = await open(browser, browserName, 360, 800);
  const kids = await page.locator(".composer form > button, .composer form > textarea, .composer form > .voice-btn").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? e.tagName.toLowerCase()));
  expect(kids[0]).toBe("plus-btn");
  // retry (โหมด serial รันทั้งชุดใหม่ บัญชีเดิมมีประวัติแชร์ตำแหน่งแล้ว) → ตรวจค่าเริ่มต้นเฉพาะรอบแรก
  if (info.retry === 0) expect(await quickOrder(page)).toEqual(["camera", "sticker"]);
  else expect(await quickOrder(page)).toHaveLength(2);
  await expect(page.locator(".composer .clip-btn")).toHaveCount(0);
  // ไมค์อยู่ขวาสุดของช่องพิมพ์เหมือนเดิม
  const mic = page.locator(".composer form button:has([data-icon=mic])").last();
  await expect(mic).toBeVisible();
  expect((await mic.boundingBox())!.x).toBeGreaterThan((await page.locator(".composer textarea").boundingBox())!.x);
  for (const s of ["[data-testid=plus-btn]", ".composer form .quick-btn >> nth=0", ".composer form .quick-btn >> nth=1"]) await expectTarget(page, s);
  if (browserName === "chromium") {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/composer-360x800-after.png` });
  }
  // พิมพ์อยู่ (มือถือ) = ซ่อนปุ่มใช้บ่อย → ช่องพิมพ์กว้างขึ้น
  const before = (await page.locator(".composer textarea").boundingBox())!.width;
  await page.locator(".composer textarea").fill("hello");
  await expect(page.locator(".composer form .quick-btn").first()).toBeHidden();
  const after = (await page.locator(".composer textarea").boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 60);
  await ctx.close();
});

for (const s of [
  { w: 280, h: 653 },
  { w: 360, h: 800 },
  { w: 390, h: 844 },
  { w: 1280, h: 800 },
]) {
  test(`${s.w}×${s.h}: เมนู + ทุกแถว ≥ 44 · แชร์ตำแหน่ง → การ์ดแผนที่ + เปิดแผนที่`, async ({ browser, browserName }) => {
    const { ctx, page } = await open(browser, browserName, s.w, s.h, { geo: true });
    await page.locator("[data-testid=plus-btn]").click();
    await expect(page.getByTestId("plus-sheet")).toBeVisible();
    for (const id of await rowIds(page)) await expectTarget(page, `[data-testid=${id}]`, 44);
    if (s.w === 360 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/plus-sheet-360x800.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByTestId("plus-location").click();
    await expect(page.getByTestId("plus-sheet")).toHaveCount(0);
    await expect(page.getByTestId("loc-sheet")).toBeVisible();
    await expect(page.getByTestId("loc-acc")).toContainText("12");
    await expect(page.locator("[data-testid=loc-sheet] .minimap img").first()).toBeVisible();
    await expectTarget(page, "[data-testid=loc-send]");
    if (s.w === 360 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/location-confirm-360x800.png` });
    // ข้อความใหม่ต้องเลื่อนลงท้ายก่อนวาดจอ: วัดระยะจากท้ายแชท ณ จังหวะที่การ์ดถูกใส่ลง DOM (MutationObserver = หลัง commit ก่อน paint)
    // เดิม useEffect → การ์ดโผล่ที่ตำแหน่งเก่า 1 เฟรมแล้วกระโดด = ต้นเหตุปุ่มเปิดแผนที่ "ถูกบัง" เป็นครั้งคราว
    await page.evaluate(() => {
      const list = document.querySelector(".msgs")!;
      const old = new Set(list.querySelectorAll("[data-testid=loc-card]")); // ประวัติแสดงจำนวนจำกัด → ดูการ์ดใบใหม่ ไม่นับจำนวน
      const w = window as unknown as { __gapAtInsert?: number };
      const mo = new MutationObserver(() => {
        const fresh = [...list.querySelectorAll("[data-testid=loc-card]")].filter((c) => !old.has(c));
        if (fresh.length && w.__gapAtInsert === undefined) w.__gapAtInsert = list.scrollHeight - list.scrollTop - list.clientHeight;
        // ติดป้ายการ์ดใหม่ (รวมใบที่ React สร้างแทนใบเดิม) — ห้ามใช้ .last(): CI ช้า .last() = การ์ดเก่าพิกัดเดียวกัน ทดสอบผิดใบ
        for (const c of fresh) c.setAttribute("data-e2e-new", "");
      });
      mo.observe(list, { childList: true, subtree: true });
    });
    await page.getByTestId("loc-send").click();
    await expect(page.getByTestId("loc-sheet")).toHaveCount(0);
    const card = page.locator("[data-testid=loc-card][data-e2e-new]").last();
    await expect(card).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => (window as unknown as { __gapAtInsert?: number }).__gapAtInsert)).toBeLessThanOrEqual(1);
    await expect(card.getByTestId("loc-open")).toHaveAttribute("href", /query=17\.97571,102\.6332$/);
    await expectTarget(page, "[data-testid=loc-card][data-e2e-new] >> nth=-1 >> [data-testid=loc-open]", 44, "center"); // ในแชท: กลางจอ (ไม่ชนหัวห้อง/ช่องพิมพ์)
    const cb = (await card.boundingBox())!;
    expect(cb.x + cb.width).toBeLessThanOrEqual(s.w + 0.5);
    if (s.w === 360 && browserName === "chromium") await page.screenshot({ path: `${SHOTS}/location-card-360x800.png` });
    await ctx.close();
  });
}

test("ตัวอักษร 200% ที่ 360: แผ่น + และแผ่นตำแหน่ง ปุ่มยังอยู่ในจอ ≥ 44", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, browserName, 360, 800, { geo: true });
  const big = () =>
    page.evaluate(() => {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("[role=dialog] *, [role=menu] *"))) el.style.setProperty("font-size", `${parseFloat(getComputedStyle(el).fontSize) * 2}px`, "important");
    });
  await page.locator("[data-testid=plus-btn]").click();
  await big();
  for (const id of await rowIds(page)) await expectTarget(page, `[data-testid=${id}]`, 44);
  await page.getByTestId("plus-location").click();
  await expect(page.getByTestId("loc-send")).toBeVisible();
  await big();
  await expectTarget(page, "[data-testid=loc-send]");
  await expectTarget(page, "[data-testid=loc-sheet] .sheet-actions .btn:not(.btn-primary)");
  await ctx.close();
});

test("ปิดสิทธิ์ตำแหน่ง → บอกวิธีเปิดสิทธิ์ · ไม่ส่งอะไร", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, browserName, 390, 844, { denied: true });
  await expect(page.getByTestId("loc-card").first()).toBeVisible(); // ประวัติโหลดแล้ว (เทสก่อนหน้าส่งการ์ดไว้)
  const cards = await page.getByTestId("loc-card").count();
  await page.locator("[data-testid=plus-btn]").click();
  await page.getByTestId("plus-location").click();
  await expect(page.getByTestId("loc-error")).toBeVisible();
  await expect(page.getByTestId("loc-error")).toContainText("ตำแหน่ง");
  await expect(page.getByTestId("loc-send")).toHaveCount(0);
  await expectTarget(page, "[data-testid=loc-retry]");
  await page.locator("[data-testid=loc-sheet] .sheet-actions .btn:not(.btn-primary)").click();
  await expect(page.getByTestId("loc-card")).toHaveCount(cards);
  await ctx.close();
});

test("ใช้ตำแหน่งบ่อย → เปิดห้องใหม่ ปุ่มใช้บ่อยมีตำแหน่ง · ระหว่างใช้ลำดับไม่สลับ", async ({ browser, browserName }) => {
  const { ctx, page } = await open(browser, browserName, 390, 844, { geo: true });
  const first = await quickOrder(page);
  // นับเพิ่ม 3 ครั้ง (เปิดแผ่นตำแหน่งแล้วยกเลิก) → ลำดับบนหน้านี้ยังเหมือนเดิม
  for (let i = 0; i < 3; i++) {
    await page.locator("[data-testid=plus-btn]").click();
    await page.getByTestId("plus-location").click();
    await expect(page.getByTestId("loc-sheet")).toBeVisible();
    await page.locator("[data-testid=loc-sheet] .sheet-actions .btn:not(.btn-primary)").click();
  }
  expect(await quickOrder(page)).toEqual(first);
  await page.reload();
  await page.waitForSelector(".composer textarea");
  const next = await quickOrder(page);
  expect(next[0]).toBe("location");
  // กดตรงจากปุ่มใช้บ่อย = ทำงานทันที (เปิดแผ่นตำแหน่ง)
  await page.locator(".composer form .quick-btn[data-quick=location]").click();
  await expect(page.getByTestId("loc-sheet")).toBeVisible();
  await ctx.close();
});
