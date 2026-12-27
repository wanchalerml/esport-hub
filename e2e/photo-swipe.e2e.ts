/**
 * #photo-swipe (issue #192 PR C · Kelvin 27 ธ.ค. 10:41): ในหน้าดูรูป ปัดซ้าย/ขวา = รูปก่อน/ถัดไปของห้องเดียวกัน ตามลำดับเวลา
 * - ปุ่ม ← → บนคีย์บอร์ด · ปุ่มลูกศรบนจอ · บอกตำแหน่ง 2/5
 * - ใช้เฉพาะรูปที่โหลดมาแล้ว (ไม่ขอประวัติเพิ่ม) · โหลดล่วงหน้าแค่ข้างละ 1
 * - ซูมอยู่ = ลากเลื่อน ไม่เปลี่ยนรูป · ปัดลงยังปิด · ปัดกี่รูปก็ย้อนกลับครั้งเดียวกลับห้อง
 * - ไม่โผล่: รูปที่ถูกลบ · รูปจากคนที่บล็อก · รูปที่ยังเบลอสำหรับผู้เยาว์ (จนกว่าจะกดเปิดในห้อง)
 * - รูป/ข้อความใหม่เข้าระหว่างดู = รูปที่ดูอยู่ไม่กระโดด
 * ห้อง swipeRoom (global-setup): p1 so · p2 so · p3 sb (sv บล็อก) · p4 so · p5 sv · p6 so · จอ 344 · Chromium (หลายบัญชี state ร่วม → serial)
 */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { swipeRoom: string; swipeTeenDm: string; swipeKeys: Record<string, string> };
const file = (key: string) => key.split("/").pop()!;
const viewer = (p: Page) => p.getByTestId("photo-viewer");
const shownKey = (p: Page) => viewer(p).getAttribute("data-key");
const pos = (p: Page) => p.getByTestId("photo-pos");
const layerState = (p: Page) => p.evaluate(() => (history.state as { __arenaLayer?: string } | null)?.__arenaLayer ?? null);
const arenaBack = (p: Page) => p.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.() ?? "missing");

test.beforeEach(({ browserName }) => test.skip(browserName !== "chromium", "หลายบัญชี + state ร่วม — Chromium"));

async function open(browser: Browser, who: "psv" | "pst" | "pso", room = data().swipeRoom) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: 344, height: 740 },
    hasTouch: true,
    storageState: `${STATE}/${who}.json`,
    baseURL: BASE,
  });
  await ctx.addCookies([{ name: "lang", value: "en", url: BASE }]);
  // นับคำขอประวัติข้อความทาง WebSocket (ต้องไม่ยิงเพิ่มเพื่อหารูปเก่า)
  await ctx.addInitScript(() => {
    const w = window as unknown as { __history: number };
    w.__history = 0;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, ...a: Parameters<WebSocket["send"]>) {
      if (typeof a[0] === "string" && a[0].includes('"history"')) w.__history++;
      return send.apply(this, a);
    };
  });
  const page = await ctx.newPage();
  await page.goto(`/chat/c/${encodeURIComponent(room)}`);
  await page.waitForSelector(".composer textarea");
  await page.waitForLoadState("networkidle");
  return { ctx, page };
}

const thumb = (p: Page, key: string) => p.locator(`a[data-testid=photo-thumb][href*="${file(key)}"]`);
async function openKey(p: Page, key: string) {
  await thumb(p, key).scrollIntoViewIfNeeded();
  await thumb(p, key).click();
  await expect(viewer(p)).toBeVisible();
  await expect.poll(() => shownKey(p)).toBe(key);
}
/** ลากด้วยนิ้ว/เมาส์บนตัวดู (pointer events เดียวกัน) */
async function drag(p: Page, dx: number, dy: number) {
  const box = (await viewer(p).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
  await p.mouse.up();
}
/** เดินจากรูปที่ดูอยู่ไปถึงรูปสุดท้ายด้วยปุ่มถัดไป · คืน key ทุกรูปที่ผ่าน */
async function walkToEnd(p: Page) {
  const seen = [(await shownKey(p))!];
  while (await p.getByTestId("photo-next").isEnabled()) {
    await p.getByTestId("photo-next").click();
    await expect.poll(() => shownKey(p)).not.toBe(seen[seen.length - 1]);
    seen.push((await shownKey(p))!);
  }
  return seen;
}

test("ปัด/ลูกศร/คีย์บอร์ด = รูปก่อน/ถัดไปตามเวลา · ข้ามรูปคนที่บล็อก · ไม่ขอประวัติเพิ่ม · โหลดล่วงหน้าข้างละ 1 · ย้อนกลับครั้งเดียวกลับห้อง", async ({ browser }) => {
  const k = data().swipeKeys;
  const { ctx, page: p } = await open(browser, "psv");
  const url0 = p.url();
  await expect(thumb(p, k.p3)).toHaveCount(1); // รูปของคนที่บล็อกยังอยู่ในห้องตามเดิม แต่ไม่อยู่ในการปัด
  const media: string[] = [];
  p.on("request", (r) => {
    const f = Object.entries(k).find(([, key]) => r.url().includes(file(key)));
    if (f) media.push(f[0]);
  });
  await openKey(p, k.p1);
  await expect(pos(p)).toHaveText(/^1\/\d+$/);
  const n = Number((await pos(p).textContent())!.split("/")[1]);
  expect(n).toBeGreaterThanOrEqual(5);
  await p.waitForTimeout(400);
  // โหลดล่วงหน้าแค่รูปติดกัน (p2) · ไม่แตะรูปไกล
  expect(media.filter((m) => !["p1", "p2"].includes(m))).toEqual([]);
  await expect(p.getByTestId("photo-prev")).toBeDisabled();
  await drag(p, -200, 0); // ปัดซ้าย = ถัดไป
  await expect.poll(() => shownKey(p)).toBe(k.p2);
  await expect(pos(p)).toHaveText(`2/${n}`);
  await drag(p, -200, 10);
  await expect.poll(() => shownKey(p)).toBe(k.p4); // ข้าม p3 (บล็อก)
  await p.keyboard.press("ArrowRight");
  await expect.poll(() => shownKey(p)).toBe(k.p5);
  await p.keyboard.press("ArrowLeft");
  await expect.poll(() => shownKey(p)).toBe(k.p4);
  await drag(p, 200, 0); // ปัดขวา = ก่อนหน้า
  await expect.poll(() => shownKey(p)).toBe(k.p2);
  await p.getByTestId("photo-prev").click();
  await expect.poll(() => shownKey(p)).toBe(k.p1);
  const seen = await walkToEnd(p);
  expect(seen.slice(0, 5)).toEqual([k.p1, k.p2, k.p4, k.p5, k.p6]);
  expect(seen).not.toContain(k.p3);
  await expect(pos(p)).toHaveText(`${n}/${n}`);
  expect(await p.evaluate(() => (window as unknown as { __history: number }).__history)).toBe(0);
  // ปัดมาหลายรูป → ย้อนกลับครั้งเดียว = กลับห้อง (ไม่มีขั้น history ต่อรูป)
  await p.goBack();
  await expect(viewer(p)).toHaveCount(0);
  expect(p.url()).toBe(url0);
  await expect.poll(() => layerState(p)).toBeNull();
  await expect(p.locator(".composer textarea")).toBeVisible();
  // แอป Android: ปุ่มย้อนกลับของเครื่องก็ครั้งเดียวเหมือนกัน
  await openKey(p, k.p1);
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  await expect.poll(() => shownKey(p)).toBe(k.p4);
  expect(await arenaBack(p)).toBe("handled");
  await expect(viewer(p)).toHaveCount(0);
  await expect.poll(() => layerState(p)).toBeNull();
  expect(await arenaBack(p)).toBe("");
  await ctx.close();
});

test("ซูมอยู่ = ลากเลื่อนรูป ไม่เปลี่ยนรูป · ปัดลงยังปิด", async ({ browser }) => {
  const k = data().swipeKeys;
  const { ctx, page: p } = await open(browser, "psv");
  await openKey(p, k.p2);
  await viewer(p).dblclick();
  await expect(viewer(p)).toHaveAttribute("data-zoom", "2.50");
  await drag(p, -200, 0);
  await expect.poll(() => shownKey(p)).toBe(k.p2);
  await expect(viewer(p)).toHaveAttribute("data-zoom", "2.50");
  await p.waitForTimeout(450); // ไม่นับเป็นดับเบิลคลิกต่อเนื่อง
  await viewer(p).dblclick();
  await expect(viewer(p)).toHaveAttribute("data-zoom", "1.00");
  await drag(p, -200, 0);
  await expect.poll(() => shownKey(p)).toBe(k.p4);
  // ไปรูปใหม่ = ซูมเริ่มที่ 1×
  await expect(viewer(p)).toHaveAttribute("data-zoom", "1.00");
  await drag(p, 10, 180); // ปัดลง
  await expect(viewer(p)).toHaveCount(0);
  await expect.poll(() => layerState(p)).toBeNull();
  await ctx.close();
});

test("รูป/ข้อความใหม่เข้าระหว่างดู = รูปที่ดูอยู่ไม่กระโดด · ปัดไปรูปใหม่ได้", async ({ browser }) => {
  const k = data().swipeKeys;
  const { ctx, page: p } = await open(browser, "psv");
  const owner = await open(browser, "pso");
  await openKey(p, k.p4);
  const before = (await pos(p).textContent())!;
  const n = Number(before.split("/")[1]);
  const fresh = await owner.page.evaluate(async (room) => {
    const c = document.createElement("canvas");
    c.width = 200;
    c.height = 150;
    c.getContext("2d")!.fillRect(0, 0, 200, 150);
    const blob = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/png"));
    const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
    const h = { "x-csrf-token": m ? decodeURIComponent(m[1]) : "" };
    const up = await fetch(`/chat/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...h, "Content-Type": "image/png" }, body: blob });
    const { key } = (await up.json()) as { key: string };
    for (const body of [{ content: `new text ${Date.now()}` }, { attachments: [key] }])
      await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ ...body, nonce: crypto.randomUUID() }) });
    return key;
  }, data().swipeRoom);
  await expect(pos(p)).toHaveText(before.replace(`/${n}`, `/${n + 1}`), { timeout: 10_000 });
  expect(await shownKey(p)).toBe(k.p4);
  const seen = await walkToEnd(p);
  expect(seen[seen.length - 1]).toBe(fresh);
  await owner.ctx.close();
  await ctx.close();
});

test("รูปที่ถูกลบไม่โผล่จากการปัด", async ({ browser }) => {
  const k = data().swipeKeys;
  const { ctx, page: p } = await open(browser, "psv");
  const png = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 200;
      c.height = 150;
      const g = c.getContext("2d")!;
      g.fillStyle = "#e33";
      g.fillRect(0, 0, 200, 150);
      return c.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
  await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "del.png", mimeType: "image/png", buffer: png });
  const key = ((await (await up).json()) as { key: string }).key;
  await expect(thumb(p, key)).toHaveCount(1, { timeout: 10_000 });
  // ลบข้อความของตัวเอง (แตะข้อความ → ลบ → ยืนยัน)
  const msg = p.locator(".msg[data-mid]", { has: thumb(p, key) });
  await msg.locator(".stamp").click();
  p.once("dialog", (d) => void d.accept());
  await msg.getByRole("button", { name: "Delete" }).click();
  await expect(thumb(p, key)).toHaveCount(0, { timeout: 10_000 });
  await openKey(p, k.p1);
  const seen = await walkToEnd(p);
  expect(seen).not.toContain(key);
  expect(seen).toContain(k.p6);
  await ctx.close();
});

test("ผู้เยาว์: รูปที่ยังเบลอไม่โผล่จากการปัด · กดเปิดในห้องแล้วจึงปัดถึง", async ({ browser }) => {
  const k = data().swipeKeys;
  // DM กับเพื่อนผู้ใหญ่ที่ไม่อยู่เซิร์ฟเวอร์เดียวกัน → รูปของเขาเบลอ (แตะเพื่อดู) · ไม่มีรูปที่แตะเปิดเต็มจอได้
  const { ctx, page: p } = await open(browser, "pst", data().swipeTeenDm);
  await expect(p.locator(".blurbox")).toHaveCount(2);
  for (const key of [k.f1, k.f2]) await expect(thumb(p, key)).toHaveCount(0);
  const png = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 200;
      c.height = 150;
      const g = c.getContext("2d")!;
      g.fillStyle = "#2a8";
      g.fillRect(0, 0, 200, 150);
      return c.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
  await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "teen.png", mimeType: "image/png", buffer: png });
  const mine = ((await (await up).json()) as { key: string }).key;
  await expect(thumb(p, mine)).toHaveCount(1, { timeout: 10_000 });
  // รูปของตัวเองรูปเดียวที่ดูได้ = ไม่มีปุ่มเลื่อน/ตำแหน่ง · ปัดแล้วไม่เปลี่ยน
  await openKey(p, mine);
  await expect(pos(p)).toHaveCount(0);
  await drag(p, 200, 0);
  await expect.poll(() => shownKey(p)).toBe(mine);
  await p.getByTestId("photo-viewer-close").click();
  await expect(viewer(p)).toHaveCount(0);
  // กดเปิดรูป f2 ในห้อง → ปัดถึงได้ (f1 ที่ยังเบลอไม่โผล่)
  const box = p.locator(".msg[data-mid] .blurbox", { has: p.locator(`img[src*="${file(k.f2)}"]`) });
  await box.scrollIntoViewIfNeeded();
  await box.click();
  await expect(thumb(p, k.f2)).toHaveCount(1);
  await openKey(p, mine);
  await expect(pos(p)).toHaveText("2/2");
  await p.keyboard.press("ArrowLeft");
  await expect.poll(() => shownKey(p)).toBe(k.f2);
  await expect(pos(p)).toHaveText("1/2");
  await expect(p.getByTestId("photo-prev")).toBeDisabled(); // f1 ยังเบลอ = ไม่อยู่ในการปัด
  expect(await walkToEnd(p)).toEqual([k.f2, mine]);
  await ctx.close();
});
