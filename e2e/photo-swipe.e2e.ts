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
  await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
  const key = ((await (await up).json()) as { key: string }).key;
  await expect(thumb(p, key)).toHaveCount(1, { timeout: 10_000 });
  // ลบข้อความของตัวเอง (แผ่นของข้อความ → ลบ → ยืนยัน)
  await p.locator(".msg[data-mid]", { has: thumb(p, key) }).locator(".stamp").click({ button: "right" });
  p.once("dialog", (d) => void d.accept());
  await p.locator(".sheet-item.danger").click();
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
  await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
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

/* ---------- รวมกับของใหม่ใน main (คอมเมนต์แผน PR #196 · 29 ธ.ค.) ---------- */

/** ส่งรูป n ใบเป็นข้อความเดียวจากหน้าเว็บของคนนั้น · คืน id ข้อความ + key ตามลำดับ */
const sendPhotos = (p: Page, room: string, n: number) =>
  p.evaluate(
    async ([room, n]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const h = { "x-csrf-token": m ? decodeURIComponent(m[1]) : "" };
      const keys: string[] = [];
      for (let i = 0; i < Number(n); i++) {
        const c = document.createElement("canvas");
        [c.width, c.height] = i % 2 ? [900, 600] : [600, 900];
        const g = c.getContext("2d")!;
        g.fillStyle = `hsl(${i * 55} 60% 45%)`;
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = "#fff";
        g.font = "300px sans-serif";
        g.fillText(String(i + 1), c.width / 2 - 80, c.height / 2 + 100);
        const blob = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/png"));
        keys.push(((await (await fetch(`/chat/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...h, "Content-Type": "image/png" }, body: blob })).json()) as { key: string }).key);
      }
      const r = await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ attachments: keys, nonce: crypto.randomUUID() }) });
      const j = (await r.json()) as { id?: string; message?: { id: string } };
      return { id: (j.id ?? j.message?.id)!, keys };
    },
    [room, n] as const,
  );
const call = (p: Page, method: string, path: string, body?: unknown) =>
  p.evaluate(
    async ([method, path, body]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path, { method, headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" }, body: body ? body : undefined });
      return { status: r.status, body: await r.text() };
    },
    [method, path, body ? JSON.stringify(body) : ""] as const,
  );
/** ลากนิ้วค้างไว้ (ยังไม่ยก) → คืนฟังก์ชันยกนิ้ว */
async function hold(p: Page, dx: number) {
  const cdp = await p.context().newCDPSession(p);
  const at = (x: number) => ({ touchPoints: [{ x, y: 400 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", ...at(172) });
  for (let i = 1; i <= 8; i++) {
    await p.waitForTimeout(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", ...at(172 + (dx * i) / 8) });
  }
  return async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  };
}
/** ระยะที่รูปเลื่อนจากกลางจอ */
const shift = (p: Page, id = "photo-viewer-img") => p.getByTestId(id).last().evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m41));

test("รูปขยับตามนิ้ว + รูปถัดไปตามมา · ปล่อยก่อนถึง = เด้งกลับ · รูปแรก/สุดท้ายปัดต่อ = เด้งกลับ ไม่ปิดหน้า", async ({ browser }) => {
  const k = data().swipeKeys;
  const { ctx, page: p } = await open(browser, "psv");
  await openKey(p, k.p2);
  let up = await hold(p, -120);
  await expect.poll(() => shift(p)).toBe(-120);
  // รูปถัดไปโผล่เข้ามาในจอแล้ว (344 + 16 − 120)
  expect(await shift(p, "photo-viewer-side")).toBe(240);
  await up();
  await expect.poll(() => shownKey(p)).toBe(k.p4);
  await expect.poll(() => shift(p)).toBe(0);
  up = await hold(p, -40);
  await expect.poll(() => shift(p)).toBe(-40);
  await up();
  await expect.poll(() => shift(p)).toBe(0);
  expect(await shownKey(p)).toBe(k.p4);
  await p.getByTestId("photo-viewer-close").click();
  // รูปแรก
  await openKey(p, k.p1);
  up = await hold(p, 160);
  await expect.poll(() => shift(p)).toBe(48); // ฝืด 0.3
  await up();
  await expect.poll(() => shift(p)).toBe(0);
  await expect(viewer(p)).toBeVisible();
  expect(await shownKey(p)).toBe(k.p1);
  // รูปสุดท้าย
  const end = (await walkToEnd(p)).pop()!;
  up = await hold(p, -160);
  await expect.poll(() => shift(p)).toBe(-48);
  await up();
  await expect.poll(() => shift(p)).toBe(0);
  await expect(viewer(p)).toBeVisible();
  expect(await shownKey(p)).toBe(end);
  await ctx.close();
});

test("ข้อความหลายรูป (+N) ปัดครบทุกรูปตามลำดับ · ต่อด้วยรูปที่ส่งต่อมา · ส่งไม่สำเร็จไม่ทำให้ลำดับกระโดด · ลบตอนกำลังดู = ไปรูปข้างเคียง", async ({ browser }) => {
  const { ctx, page: p } = await open(browser, "psv");
  const o = await open(browser, "pso");
  const room = data().swipeRoom;
  const six = await sendPhotos(o.page, room, 6);
  await expect(p.getByTestId("photo-more")).toBeVisible({ timeout: 10_000 }); // แสดง 4 ช่อง +2
  // ส่งต่อรูปจาก DM ที่คนดูเปิดไม่ได้ → มาเป็นข้อความใหม่ในห้องนี้
  const f = await open(browser, "pst", data().swipeTeenDm);
  const src = (await f.page.locator(".msg[data-mid]", { has: f.page.locator("img.att") }).last().getAttribute("data-mid"))!;
  const fw = await call(f.page, "POST", "/chat/api/forward", { from: data().swipeTeenDm, id: src, to: [{ room, nonce: crypto.randomUUID() }] });
  expect(fw.status, fw.body).toBe(200);
  await f.ctx.close();
  const tag = p.locator(".msg[data-mid]", { has: p.locator(".fwd-tag") }).last();
  await expect(tag.getByTestId("photo-thumb")).toHaveCount(1, { timeout: 10_000 });
  await openKey(p, six.keys[1]); // เปิดจากรูปที่ 2 ของข้อความ
  await p.getByTestId("photo-prev").click();
  await expect.poll(() => shownKey(p)).toBe(six.keys[0]);
  const seen = await walkToEnd(p);
  expect(seen.slice(0, 6)).toEqual(six.keys);
  expect(seen).toHaveLength(7); // + รูปที่ส่งต่อ
  expect((await tag.getByTestId("photo-thumb").getAttribute("href"))!).toContain(file(seen[6]));
  await p.getByTestId("photo-viewer-close").click();
  // ส่งรูปไม่สำเร็จ → ลำดับเดิม
  await openKey(p, six.keys[0]);
  const at = (await pos(p).textContent())!;
  await p.getByTestId("photo-viewer-close").click();
  await p.route("**/chat/api/upload?**", (r) => r.fulfill({ status: 507, contentType: "application/json", body: JSON.stringify({ error: "storage_full" }) }));
  await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await p.getByTestId("photo-send").click();
  await expect(p.getByTestId("photo-sheet").locator('[data-state="failed"]')).toHaveCount(1);
  p.once("dialog", (d) => void d.accept());
  await p.keyboard.press("Escape");
  await expect(p.getByTestId("photo-sheet")).toHaveCount(0);
  await p.unroute("**/chat/api/upload?**");
  await openKey(p, six.keys[0]);
  await expect(pos(p)).toHaveText(at);
  // เจ้าของลบข้อความระหว่างที่เราปัดมาดูอยู่ (เปิดจากรูปอื่น) → ไม่ค้างแสดงรูปที่ลบ
  await p.getByTestId("photo-viewer-close").click();
  await openKey(p, data().swipeKeys.p6);
  while ((await shownKey(p)) !== six.keys[2]) await p.getByTestId("photo-next").click();
  await o.page.locator(`.msg[data-mid="${six.id}"]`).locator(".stamp").click({ button: "right" });
  o.page.once("dialog", (d) => void d.accept());
  await o.page.locator(".sheet-item.danger").click();
  await expect.poll(async () => six.keys.includes((await shownKey(p))!), { timeout: 10_000 }).toBe(false);
  await expect(viewer(p)).toBeVisible();
  const left = await walkToEnd(p);
  for (const x of six.keys) expect(left).not.toContain(x);
  await o.ctx.close();
  await ctx.close();
});

test("เปิดรูปจากข้อความเก่าที่กระโดดไปหา (หมุด/ดาว/ค้นหา) → ปัดรูปรอบ ๆ ได้ · ไม่ขอประวัติเพิ่มตอนปัด", async ({ browser }) => {
  test.setTimeout(150_000);
  const o = await open(browser, "pso");
  // ห้องของข้อนี้เอง (ข้อความคั่นเยอะ ไม่ให้ดันรูปของข้ออื่นพ้นหน้าแรก)
  const srv = JSON.parse((await call(o.page, "POST", "/chat/api/servers", { name: "Swipe jump", country_zone: "la", is_discoverable: true })).body) as { id: string };
  const chans = JSON.parse((await call(o.page, "GET", `/chat/api/servers/${srv.id}/channels`)).body) as { id: string }[];
  const room = `channel:${chans[0].id}`;
  const v0 = await open(browser, "psv");
  expect((await call(v0.page, "POST", `/chat/api/servers/${srv.id}/join`, {})).status).toBeLessThan(300);
  const [m1, m2, m3] = [await sendPhotos(o.page, room, 1), await sendPhotos(o.page, room, 2), await sendPhotos(o.page, room, 1)];
  await o.page.goto(`/chat/c/${encodeURIComponent(room)}`);
  await o.page.locator(`.msg[data-mid="${m2.id}"]`).locator(".stamp").click({ button: "right" });
  await o.page.getByTestId("sheet-pin").click();
  await expect(o.page.getByTestId("pin-bar")).toBeVisible();
  // ดันรูปให้พ้นหน้าแรกของประวัติ (50 ข้อความ) · เพดานส่งของห้อง 15 / 10 วิ ต่อคน
  const url = `/chat/api/rooms/${encodeURIComponent(room)}/messages`;
  for (let i = 0; i < 4; i++) {
    await o.page.waitForTimeout(10_200);
    for (const x of [v0.page, o.page]) for (let j = 0; j < 7; j++) expect((await call(x, "POST", url, { content: `t${i}${j}`, nonce: crypto.randomUUID() })).status).toBeLessThan(300);
  }
  await v0.ctx.close();
  await o.ctx.close();
  const { ctx, page: p } = await open(browser, "psv", room);
  await expect(p.getByTestId("pin-bar")).toBeVisible();
  await expect(p.getByTestId("photo-thumb")).toHaveCount(0);
  await p.getByTestId("pin-bar").locator(".quote").click();
  await expect(thumb(p, m2.keys[0])).toHaveCount(1, { timeout: 10_000 });
  await openKey(p, m2.keys[0]);
  const asked = await p.evaluate(() => (window as unknown as { __history: number }).__history);
  await drag(p, 200, 0);
  await expect.poll(() => shownKey(p)).toBe(m1.keys[0]);
  expect(await walkToEnd(p)).toEqual([...m1.keys, ...m2.keys, ...m3.keys]);
  expect(await p.evaluate(() => (window as unknown as { __history: number }).__history)).toBe(asked);
  await ctx.close();
});

/** WebView textZoom (ชุดเดียวกับ e2e/chat-room-fit) */
function textZoom(f: number) {
  if (f === 1) return;
  const done = new WeakSet<Element>();
  const run = (root: Element) => {
    const els = [root, ...root.querySelectorAll("*")].filter((el) => !done.has(el));
    const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize) / (el.parentElement && done.has(el.parentElement) && getComputedStyle(el).fontSize === getComputedStyle(el.parentElement).fontSize ? f : 1));
    els.forEach((el, i) => (done.add(el), (el as HTMLElement).style.setProperty("font-size", `${sizes[i] * f}px`, "important")));
  };
  document.addEventListener("DOMContentLoaded", () => {
    run(document.documentElement);
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n instanceof Element && run(n)))).observe(document.documentElement, { childList: true, subtree: true });
  });
}
for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`คำแนะนำ ${lang}: บอกว่าปัดซ้าย/ขวาได้ · 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async ({ browser }) => {
    for (const width of [320, 360])
      for (const zoom of [1, 1.5]) {
        const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, storageState: `${STATE}/psv.json`, baseURL: BASE });
        await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
        await ctx.addInitScript(textZoom, zoom);
        const p = await ctx.newPage();
        await p.goto(`/chat/c/${encodeURIComponent(data().swipeRoom)}`);
        await p.getByTestId("photo-thumb").nth(1).click();
        await expect(pos(p)).toBeVisible();
        const bar = p.locator(".photo-viewer .screen-viewer-bar");
        const r = await bar.evaluate((el) => {
          const help = el.querySelector(".help")!;
          const b = el.getBoundingClientRect();
          return { over: el.scrollWidth - el.clientWidth, right: b.right, height: b.height, help: help.scrollWidth - help.clientWidth, helpW: help.getBoundingClientRect().width };
        });
        expect(r.over, `${width} ${zoom}`).toBeLessThanOrEqual(0);
        expect(r.help, `${width} ${zoom}`).toBeLessThanOrEqual(0);
        expect(r.right).toBeLessThanOrEqual(width);
        expect(r.height, `${width} ${zoom}`).toBeLessThan(220);
        for (const id of ["photo-prev", "photo-next", "photo-viewer-close"]) {
          const b = (await p.getByTestId(id).boundingBox())!;
          expect(Math.min(b.width, b.height), id).toBeGreaterThanOrEqual(44);
          expect(b.x + b.width).toBeLessThanOrEqual(width);
        }
        await expect.poll(() => p.getByTestId("photo-viewer-img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        if (lang === "th" || lang === "en") {
          await p.waitForTimeout(250);
          await p.screenshot({ path: `docs/review/photo-swipe/${lang}-${width}-${zoom * 100}.png` });
          if (width === 360 && zoom === 1) {
            const up = await hold(p, -150);
            await p.screenshot({ path: `docs/review/photo-swipe/${lang}-drag.png` });
            await up();
          }
        }
        await ctx.close();
      }
  });
