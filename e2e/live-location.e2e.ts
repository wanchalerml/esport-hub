/**
 * #live-location · #live-arrive ขั้น 1 (issue #284): แชร์ตำแหน่งสด 1:1 — คนแชร์ live1 (Mali) → คนดู live2 (Nok) · GPS และแผนที่จำลอง (ไม่ออกเน็ต)
 * 1 คนแชร์ได้ทีละชุด → รันเรียงในไฟล์ และหยุดของค้างก่อนทุกเทส
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { darkTheme } from "./theme";
import * as en from "../src/i18n/locales/en";
import * as ko from "../src/i18n/locales/ko";
import * as lo from "../src/i18n/locales/lo";
import * as th from "../src/i18n/locales/th";
import * as vi from "../src/i18n/locales/vi";
import * as zh from "../src/i18n/locales/zh-Hans";

const DICTS = { th, en, "zh-Hans": zh, ko, lo, vi };
const STATE = ".e2e/state";
const SHOTS = "docs/review/live-location";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });

const HOME = { latitude: 17.9757, longitude: 102.6332, accuracy: 12 };
/** เลื่อนไปทางเหนือ n เมตร */
const north = (n: number) => ({ ...HOME, latitude: HOME.latitude + n / 111_195 });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { liveDm: string }).liveDm;
const url = () => `/chat/c/${encodeURIComponent(room())}`;
/** แผนที่จำลอง: ถนนตัดกันคนละแนวต่อแผ่น */
function tile(path: string) {
  const [x, y] = path.match(/(\d+)\/(\d+)\.png/)!.slice(1).map(Number);
  const a = 40 + ((x * 37 + y * 11) % 150);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e9ecdf"/><rect x="${a + 30}" y="20" width="70" height="60" rx="6" fill="#cfe6bd"/><rect x="18" y="${a + 20}" width="60" height="44" rx="4" fill="#dcd6c8"/><path d="M0 96H256M120 0V256" stroke="#fff" stroke-width="16"/><path d="M0 ${a}L256 ${a + 30}" stroke="#f7d488" stroke-width="10"/><path d="M0 200H256M210 0V256" stroke="#fff" stroke-width="8"/></svg>`;
}

interface Who {
  ctx: BrowserContext;
  page: Page;
  /** ทุกอย่างที่ออก/เข้าเครื่องนี้ (WebSocket + /api) */
  net: string[];
}
async function open(browser: Browser, who: "live1" | "live2", o: { at?: string; size?: [number, number]; lang?: string } = {}): Promise<Who> {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: o.size?.[0] ?? 390, height: o.size?.[1] ?? 844 },
    deviceScaleFactor: 2,
    storageState: `${STATE}/${who}.json`,
    ...(who === "live1" ? { geolocation: HOME, permissions: ["geolocation"] } : {}),
  });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: "https://localhost:8790" }]);
  const page = await ctx.newPage();
  const net: string[] = [];
  await wire(page, net);
  await page.goto(o.at ?? url());
  return { ctx, page, net };
}
async function wire(page: Page, net: string[]) {
  page.on("websocket", (w) => {
    w.on("framesent", (f) => void net.push(`> ${f.payload}`));
    w.on("framereceived", (f) => void net.push(`< ${f.payload}`));
  });
  page.on("request", (r) => r.url().includes("/api/") && r.postData() && net.push(`> ${r.postData()}`));
  await page.route("**/api/map/tile/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: tile(r.request().url()) }));
}
/** หยุดของค้างจากเทสก่อน (ล้มกลางทางก็ไม่ลามเทสถัดไป) */
async function clean(page: Page) {
  await page.waitForSelector(".composer textarea");
  const stop = page.getByTestId("live-stop");
  await page.waitForTimeout(600);
  if (await stop.count()) {
    await stop.click();
    await expect(stop).toHaveCount(0);
  }
}
async function sheet(page: Page) {
  await page.getByTestId("plus-btn").click();
  await page.getByTestId("plus-location").click();
  await page.getByTestId("loc-mode-live").click();
  await expect(page.getByTestId("live-form")).toBeVisible();
}
async function begin(page: Page, minutes = 0) {
  await expect(page.getByTestId("live-start")).toBeDisabled(); // ไม่เลือกเวลาให้ก่อน
  await page.locator(".live-opt input").nth(minutes).check();
  await page.getByTestId("live-start").click();
  await expect(page.getByTestId("loc-sheet")).toHaveCount(0);
  await expect(page.getByTestId("live-bar")).toBeVisible();
}
const card = (p: Page) => p.getByTestId("live-card").last();

test("แชร์ → อีกฝั่งเห็นหมุดและเวลา → ขยับในภาพเดิม → แถบอยู่ทุกหน้า → หยุด = ไม่มีพิกัดเหลือในเครื่อง", async ({ browser }) => {
  test.setTimeout(90_000);
  const A = await open(browser, "live1");
  await clean(A.page);
  const B = await open(browser, "live2");
  await B.page.waitForSelector(".composer textarea");
  await sheet(A.page);
  await expect(A.page.getByTestId("live-form")).toContainText(th.u.live.openOnly);
  await A.page.screenshot({ path: `${SHOTS}/a-form-390.png` });
  await begin(A.page);
  await expect(A.page.getByTestId("live-bar")).toContainText(th.u.live.bar.replace("{name}", "Nok"));
  await expect(card(B.page)).toBeVisible();
  await expect(card(B.page).getByTestId("live-when")).toHaveText(th.u.live.updated.replace("{t}", th.u.live.justNow));
  await A.page.screenshot({ path: `${SHOTS}/a-room-390.png` });
  await B.page.screenshot({ path: `${SHOTS}/b-room-390.png` });
  for (const [w, n] of [[A, "a"], [B, "b"]] as const) {
    await w.page.setViewportSize({ width: 1280, height: 800 });
    await w.page.screenshot({ path: `${SHOTS}/${n}-room-1280.png` });
    await w.page.setViewportSize({ width: 390, height: 844 });
  }
  const pin = card(B.page).getByTestId("live-pin");
  const at = () => pin.evaluate((e) => parseFloat((e as HTMLElement).style.top));
  const first = await at();
  const srcs = () => card(B.page).locator(".minimap img").evaluateAll((x) => x.map((i) => (i as HTMLImageElement).src).sort().join());
  const tiles = await srcs();
  // ขยับ 60 ม. → เข้าเครื่องเพื่อนหลังครบ 15 วิ · หมุดขยับในภาพเดิม
  const moving = setInterval(() => void A.ctx.setGeolocation(north(60 + Math.random())).catch(() => {}), 2_000);
  await expect.poll(at, { timeout: 40_000 }).not.toBe(first);
  clearInterval(moving);
  expect(await at()).toBeLessThan(first);
  expect(await srcs()).toBe(tiles);
  // แถบอยู่ทุกหน้า ปิดไม่ได้ มีปุ่มเดียว
  for (const path of ["/chat/home", "/chat/friends", "/chat/settings"]) {
    await A.page.goto(path);
    await expect(A.page.getByTestId("live-bar"), path).toBeVisible();
    await expect(A.page.getByTestId("live-bar").locator("button")).toHaveCount(1);
  }
  // แถบขึ้นทันทีแม้ยังต่อเซิร์ฟเวอร์ไม่ได้
  await A.page.routeWebSocket("**/api/hub**", () => {});
  await A.page.goto("/chat/home");
  await expect(A.page.getByTestId("live-bar")).toBeVisible();
  await A.page.screenshot({ path: `${SHOTS}/a-home-390.png` });
  await A.page.getByTestId("live-stop").click();
  await expect(A.page.getByTestId("live-bar")).toHaveCount(0);
  await expect(B.page.getByTestId("live-ended").last()).toBeVisible();
  await expect(B.page.getByTestId("live-card")).toHaveCount(0);
  expect(await A.page.evaluate(() => localStorage.getItem("arena-live"))).toBeNull();
  // ไม่มีพิกัดในหน้า/ที่เก็บในเครื่องของคนดู และโหลดห้องใหม่ก็ไม่ได้มา
  await B.page.waitForTimeout(700);
  const kept = await B.page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open("arena-local");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const all: unknown[] = [];
    for (const s of db.objectStoreNames) all.push(await new Promise((ok) => (db.transaction(s).objectStore(s).getAll().onsuccess = (e) => ok((e.target as IDBRequest).result))));
    db.close();
    return JSON.stringify(all) + document.documentElement.innerHTML + JSON.stringify(localStorage);
  });
  expect(kept).toContain('"live"');
  expect(kept).not.toMatch(/17\.97|102\.63/);
  B.net.length = 0;
  await B.page.reload();
  await expect(B.page.getByTestId("live-ended").last()).toBeVisible();
  expect(B.net.join("")).not.toMatch(/17\.97|102\.63/);
  await A.ctx.close();
  await B.ctx.close();
});

test("จุดหมายซ่อนไว้ (ค่าเริ่มต้น) ไม่ออกจากเครื่อง · 2 แท็บ · ถึงแล้วแจ้ง 1 ครั้งแล้วหยุด", async ({ browser }) => {
  test.setTimeout(90_000);
  const A = await open(browser, "live1");
  await clean(A.page);
  const B = await open(browser, "live2");
  await B.page.waitForSelector(".composer textarea");
  await sheet(A.page);
  await A.page.getByTestId("dest-add").click();
  const map = A.page.getByTestId("dest-map");
  await map.scrollIntoViewIfNeeded();
  // กลางแผนที่ = ที่อยู่ตอนนี้ → บอกว่าอยู่ใกล้แล้ว
  const box = (await map.boundingBox())!;
  await A.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(A.page.getByTestId("dest-near")).toBeVisible();
  // ลากหมุดขึ้นไปทางเหนือ ~80 px ที่ซูม 15 (~360 ม.)
  const pin = (await A.page.getByTestId("dest-pin").boundingBox())!;
  await A.page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height - 2);
  await A.page.mouse.down();
  await A.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 4 });
  await A.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 80, { steps: 4 });
  await A.page.mouse.up();
  await expect(A.page.getByTestId("dest-near")).toBeHidden();
  await expect(A.page.getByTestId("dest-show")).not.toBeChecked();
  await A.page.screenshot({ path: `${SHOTS}/a-dest-390.png` });
  await begin(A.page);
  const dest = await A.page.evaluate(() => (JSON.parse(localStorage.getItem("arena-live")!) as { dest: { lat: number; lng: number } }).dest);
  expect(dest.lat - HOME.latitude).toBeGreaterThan(0.002);
  const P2 = await A.ctx.newPage();
  await wire(P2, A.net);
  await P2.goto("/chat/home");
  await expect(P2.getByTestId("live-bar")).toBeVisible();
  await expect(card(B.page)).toBeVisible();
  await expect(card(B.page).getByTestId("live-dest")).toHaveCount(0);
  // ไปถึง: ขยับเล็กน้อยต่อเนื่องให้ GPS ส่งจุดใหม่
  let k = 0;
  const go = setInterval(() => void A.ctx.setGeolocation({ latitude: dest.lat + (k++ % 2) * 0.00005, longitude: dest.lng, accuracy: 10 }).catch(() => {}), 2_000);
  await expect(B.page.getByTestId("live-arrived").last()).toHaveText(th.u.live.arrived.replace("{name}", "Mali"), { timeout: 30_000 });
  await A.page.waitForTimeout(6_000);
  clearInterval(go);
  await expect(B.page.getByTestId("live-arrived")).toHaveCount(1);
  await expect(A.page.getByTestId("live-arrived")).toHaveText(th.u.live.arrivedMe);
  await expect(A.page.getByTestId("live-bar")).toHaveCount(0);
  await expect(P2.getByTestId("live-bar")).toHaveCount(0);
  await expect(B.page.getByTestId("live-card")).toHaveCount(0);
  await B.page.screenshot({ path: `${SHOTS}/b-arrived-390.png` });
  expect(A.net.join("\n")).not.toContain('"dest":{');
  expect(B.net.join("\n")).not.toContain('"dest"');
  await A.ctx.close();
  await B.ctx.close();
});

test("เปิดให้เห็นจุดหมาย = เพื่อนเห็นหมุด · เงียบเกิน 2 นาที = บอกเวลาครั้งล่าสุด ไม่แสดงว่ายังสด", async ({ browser }) => {
  const A = await open(browser, "live1");
  await clean(A.page);
  await sheet(A.page);
  await A.page.getByTestId("dest-add").click();
  await A.page.getByTestId("dest-map").focus();
  for (let i = 0; i < 6; i++) await A.page.keyboard.press("ArrowUp");
  await A.page.getByTestId("dest-show").check();
  await begin(A.page, 1);
  const B = await open(browser, "live2");
  await expect(card(B.page).getByTestId("live-dest")).toBeVisible();
  await card(B.page).screenshot({ path: `${SHOTS}/b-card-dest.png` });
  await B.ctx.close();
  // จุดเก่า 3 นาที (เปลี่ยนอายุในข้อความที่เข้าเครื่อง)
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: `${STATE}/live2.json` });
  await ctx.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(WebSocket.prototype, "onmessage")!;
    Object.defineProperty(WebSocket.prototype, "onmessage", { ...d, set(this: WebSocket, f: (e: MessageEvent) => void) { d.set!.call(this, (e: MessageEvent) => f(new MessageEvent("message", { data: String(e.data).replace(/"age":\d+/g, '"age":180000') }))); } });
  });
  const old = await ctx.newPage();
  await wire(old, []);
  await darkTheme(old);
  await old.goto(url());
  await expect(card(old)).toHaveAttribute("data-stale", "true");
  await expect(card(old).getByTestId("live-when")).toContainText(th.u.live.stale.replace("{t}", "").trim());
  await card(old).screenshot({ path: `${SHOTS}/b-card-stale.png` });
  await old.screenshot({ path: `${SHOTS}/b-dark-stale-390.png` });
  await ctx.close();
  await A.page.getByTestId("live-stop").click();
  await expect(A.page.getByTestId("live-bar")).toHaveCount(0);
  await A.ctx.close();
});

test("เน็ตหลุดตอนกดหยุด: เลิกส่งทันที · เน็ตกลับ = หยุดจริง", async ({ browser }) => {
  const A = await open(browser, "live1");
  await clean(A.page);
  await sheet(A.page);
  await begin(A.page);
  const B = await open(browser, "live2");
  await expect(card(B.page)).toBeVisible();
  await A.page.route("**/api/rooms/*/live/**", (r) => r.abort());
  A.net.length = 0;
  await A.page.getByTestId("live-stop").click();
  await expect(A.page.getByTestId("live-stop")).toBeDisabled();
  await A.ctx.setGeolocation(north(500));
  await A.page.waitForTimeout(1_500);
  expect(A.net.join("")).not.toContain('"t":"live"');
  await A.page.unroute("**/api/rooms/*/live/**");
  await expect(A.page.getByTestId("live-bar")).toHaveCount(0, { timeout: 15_000 });
  await expect(B.page.getByTestId("live-card")).toHaveCount(0);
  await A.ctx.close();
  await B.ctx.close();
});

for (const [l, d] of Object.entries(DICTS))
  test(`${l}: แผ่นเลือก แถบ การ์ด 320/390/1280 · ตัวหนังสือ 100/150% ไม่ล้น ปุ่ม ≥ 44px`, async ({ browser }) => {
    test.setTimeout(60_000);
    const A = await open(browser, "live1", { lang: l });
    const p = A.page;
    await clean(p);
    const sizes = async (sel: string) => {
      for (const width of [320, 390, 1280]) for (const font of [1, 1.5]) {
        await p.setViewportSize({ width, height: width === 1280 ? 800 : 640 });
        await p.evaluate((f) => document.documentElement.style.setProperty("--arena-ts", String(f)), font);
        const bad = await p.locator(sel).last().evaluate((box) => {
          const out: string[] = [];
          const edge = box.getBoundingClientRect();
          for (const e of [box, ...box.querySelectorAll("button, label, a.btn, b, p, legend, .live-when, .live-opt span, .live-bar-tx span, .dest-near")]) {
            const r = e.getBoundingClientRect();
            if (r.left < -0.5 || r.right > Math.min(innerWidth, edge.right) + 0.5) out.push(`ล้น ${e.textContent}`);
            if (e.matches("button, label, a.btn") && (r.height < 43.9 || e.scrollWidth > e.clientWidth + 1)) out.push(`ปุ่ม ${e.textContent} ${r.height}`);
          }
          return out;
        });
        expect(bad, `${l} ${sel} ${width} ${font}`).toEqual([]);
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => document.documentElement.style.removeProperty("--arena-ts"));
    };
    await sheet(p);
    await expect(p.getByTestId("live-form")).toContainText(d.u.live.openOnly);
    await p.getByTestId("dest-add").click();
    await p.getByTestId("dest-map").focus();
    await p.keyboard.press("Enter");
    await expect(p.getByTestId("dest-near")).toHaveText(d.u.live.destNear);
    await sizes("[data-testid=loc-sheet] .sheet-panel");
    await p.screenshot({ path: `${SHOTS}/form-${l}.png` });
    await begin(p, 2);
    await expect(p.getByTestId("live-bar")).toContainText(d.u.live.bar.replace("{name}", "Nok"));
    await sizes("[data-testid=live-bar]");
    await sizes("[data-testid=live-card]");
    await p.screenshot({ path: `${SHOTS}/room-${l}.png` });
    await p.getByTestId("live-stop").click();
    await expect(p.getByTestId("live-bar")).toHaveCount(0);
    await expect(p.getByTestId("live-ended").last()).toHaveText(d.u.live.ended);
    await A.ctx.close();
  });
