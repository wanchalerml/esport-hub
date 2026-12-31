/**
 * #esport-instant — แอปเปิดไวจากข้อมูลในเครื่อง (Chromium · service worker เปิด · session ใหม่ของ nok ไม่ชนเทสต์อื่น)
 * - เปิดครั้งที่ 2 ตัดเน็ต → เห็นรายชื่อแชท + ข้อความในห้องจากเครื่อง
 * - ส่งตอนออฟไลน์ = เข้าคิว → เน็ตกลับส่งเอง ไม่ซ้ำ/ไม่หาย
 * - ออกจากระบบ = ล้าง cache ในเครื่องทั้งหมด (Cache Storage + IndexedDB)
 * - ตัวเลขก่อน/หลัง (เวลาเห็นรายชื่อแชทจริง · สลับแท็บ) → docs/review/instant.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;

let browser: Browser;
let ctx: BrowserContext;
let page: Page;
const nums: Record<string, number | string> = {};

test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "service worker + ตัดเน็ตจำลอง (state ร่วม) — Chromium");
  browser = await chromium.launch({ args: ["--ignore-certificate-errors"] });
});
test.afterAll(async () => {
  await ctx?.close();
  await browser?.close();
  if (Object.keys(nums).length) {
    mkdirSync("docs/review", { recursive: true });
    writeFileSync("docs/review/instant.json", JSON.stringify(nums, null, 2) + "\n");
  }
});

/** เข้าสู่ระบบใหม่ (session แยก) — ออกจากระบบตอนท้ายไม่กระทบเทสต์อื่น */
async function freshLogin(b: Browser, sw: boolean) {
  const c = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: sw ? "allow" : "block", viewport: { width: 384, height: 830 } });
  await c.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const p = await c.newPage();
  await p.goto(`${BASE}/chat/login`);
  await p.fill("input[type=email]", "e2e_nok@example.com");
  await p.click("form button.btn-primary");
  await p.goto((await p.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  await p.waitForURL("**/home");
  return { c, p };
}

/** จำลองเน็ตมือถือช้า (4G แย่ ๆ: หน่วง 300 ms · 1.6 Mbps) สำหรับวัดตัวเลขก่อน/หลัง */
async function slow4g(p: Page, on = true) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", on ? { offline: false, latency: 300, downloadThroughput: 200_000, uploadThroughput: 90_000 } : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  return cdp;
}

/** เวลาตั้งแต่เริ่มเปิดหน้า → เห็นแถวแชทแถวแรก (ms) */
async function timeToChats(p: Page, path = "/home") {
  const t0 = Date.now();
  await p.goto(`${BASE}/chat${path}`, { waitUntil: "commit" });
  await p.locator(".chatrow").first().waitFor({ timeout: 15_000 });
  return Date.now() - t0;
}
const pageCached = (p: Page, path: string) =>
  p.evaluate(async (path) => !!(await (await caches.open("arena-pages-v2")).match(location.origin + (path.startsWith("/chat") ? path : "/chat" + path))), path);
const idbRoom = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open("arena-local");
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains("kv")) return resolve(0);
          const all = db.transaction("kv").objectStore("kv").getAllKeys();
          all.onsuccess = () => resolve((all.result as string[]).filter((k) => String(k).startsWith("m:")).length);
          all.onerror = () => resolve(0);
        };
        r.onerror = () => resolve(0);
      }),
  );

test("ก่อน: ไม่มีข้อมูลในเครื่อง (service worker ปิด) — วัดเวลาเห็นรายชื่อแชท", async () => {
  const { c, p } = await freshLogin(browser, false);
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await timeToChats(p));
  nums.before_home_ms = Math.min(...runs);
  const cdp = await slow4g(p);
  const slowRuns = [];
  for (let i = 0; i < 2; i++) slowRuns.push(await timeToChats(p));
  nums.before_home_slow4g_ms = Math.min(...slowRuns);
  await cdp.detach();
  await c.close(); // ไม่ logout = session ค้างเฉย ๆ (หมดอายุเอง)
});

test("เปิดครั้งที่ 2 ตัดเน็ต → เห็นแชทจากเครื่อง · ส่งตอนออฟไลน์ → เน็ตกลับส่งเอง ไม่ซ้ำ · logout ล้าง cache", async () => {
  ({ c: ctx, p: page } = await freshLogin(browser, true));
  // service worker คุมหน้าแล้ว + เก็บหน้า /home (ครั้งแรกโหลดใหม่ 1 ครั้งให้ SW คุม)
  await page.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15_000 });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  await page.reload();
  await expect.poll(() => pageCached(page, "/home"), { timeout: 10_000 }).toBe(true);
  // เปิดห้อง → ข้อความลงเครื่อง
  await page.goto(`${BASE}/chat${dm()}`);
  await page.waitForSelector(".composer textarea");
  await page.locator(".bubble").first().waitFor();
  const before = await page.locator(".msg").count();
  await expect.poll(() => idbRoom(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(() => pageCached(page, dm()), { timeout: 10_000 }).toBe(true);

  // หลัง (ออนไลน์ มีข้อมูลในเครื่อง): เวลาเห็นรายชื่อแชท
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await timeToChats(page));
  nums.after_home_ms = Math.min(...runs);
  const cdp = await slow4g(page);
  const slowRuns = [];
  for (let i = 0; i < 2; i++) slowRuns.push(await timeToChats(page));
  nums.after_home_slow4g_ms = Math.min(...slowRuns);
  await slow4g(page, false);
  await cdp.detach();
  // สลับแท็บ (กดเมนู → เห็นเนื้อหาแท็บ) หลังเคยเปิดแล้ว
  await page.locator('nav.tabbar a.tab[href="/chat/friends"]').click();
  await page.waitForURL("**/friends");
  await page.locator('nav.tabbar a.tab[href="/chat/home"]').click();
  await page.waitForURL("**/home");
  const t0 = Date.now();
  await page.locator('nav.tabbar a.tab[href="/chat/friends"]').click();
  await page.locator('nav.tabbar a.tab[href="/chat/friends"][aria-current="page"]').waitFor();
  nums.tab_switch_ms = Date.now() - t0;

  // ตัดเน็ต → เปิดแอปใหม่ (หน้าแรก) ยังเห็นแชท
  await ctx.setOffline(true);
  nums.offline_home_ms = await timeToChats(page);
  await expect(page.locator(".chatrow").first()).toBeVisible();
  await page.screenshot({ path: "docs/review/instant-offline-home.png" });
  // ห้องแชทออฟไลน์: เห็นข้อความเดิมจากเครื่อง + บอกว่าออฟไลน์
  await page.goto(`${BASE}/chat${dm()}`);
  await page.locator(".bubble").first().waitFor({ timeout: 10_000 });
  expect(await page.locator(".msg:not(.pending)").count()).toBeGreaterThanOrEqual(Math.min(before, 1));
  await expect(page.locator(".composer p.help")).toContainText("ออฟไลน์");
  // ส่งตอนออฟไลน์ = เข้าคิว
  const text = `offline ${Date.now()}`;
  await page.fill(".composer textarea", text);
  await page.locator(".composer form button[type=submit]").click();
  await expect(page.locator('.msg.pending[data-state="queued"]')).toHaveCount(1);
  await page.screenshot({ path: "docs/review/instant-offline-room.png" });
  // เน็ตกลับ → ส่งเอง 1 ครั้ง (ไม่ซ้ำ/ไม่หาย)
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".msg.pending")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".bubble", { hasText: text })).toHaveCount(1);
  await page.reload();
  await page.waitForSelector(".composer textarea");
  await page.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
  await expect(page.locator(".bubble", { hasText: text })).toHaveCount(1);
  await expect(page.locator(".msg.pending")).toHaveCount(0);

  // ออกจากระบบ → ล้างทุกอย่างในเครื่อง
  await page.goto(`${BASE}/chat/settings/account`);
  await page.locator("button", { hasText: "ออกจากระบบ" }).click();
  await page.waitForURL((u) => u.pathname === "/chat" || u.pathname === "/chat/");
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).includes("arena-pages-v2") && !!(await (await caches.open("arena-pages-v2")).keys()).length), { timeout: 10_000 }).toBe(false);
  expect(await idbRoom(page)).toBe(0);
  // ตัดเน็ตหลัง logout → ไม่มีแชทเหลือให้เห็น
  await ctx.setOffline(true);
  await page.goto(`${BASE}/chat/home`).catch(() => {});
  await expect(page.locator(".chatrow")).toHaveCount(0);
  await ctx.setOffline(false);
});
