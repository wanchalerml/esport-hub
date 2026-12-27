/**
 * #call-native-state (issue #197 PR B): บอกแอป Android ว่าอยู่ในสาย (foreground service กันเสียงหายตอนจอดับ)
 * window.ArenaAndroid.callState(JSON {state, video}) จำลองด้วยตัวเก็บค่า · แอปกดวางจากแจ้งเตือน = event "arena-call-hangup"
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

type W = { __ncs: string[] };
async function open(who: "bg1" | "bg2", bridge = true) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  if (bridge)
    await ctx.addInitScript(() => {
      const w = window as unknown as W & { ArenaAndroid: { callState: (j: string) => void } };
      w.__ncs = [];
      w.ArenaAndroid = { callState: (j) => w.__ncs.push(j) };
    });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}${dmPath()}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page, errors };
}
const ncs = (p: Page) => p.evaluate(() => (window as unknown as W).__ncs.map((j) => JSON.parse(j) as { state: string; video: boolean }));
const setVis = (p: Page, v: "hidden" | "visible") =>
  p.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, v);
const connected = (p: Page) => expect(p.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 20_000 });

test("โทรออก/รับสาย = active หลังได้ไมค์ · เปิดกล้องกลางสาย = active+video · กดวางจากแจ้งเตือน = วางสายจริง + ended ทั้งสองฝั่ง", async () => {
  test.setTimeout(90_000);
  const callee = await open("bg2");
  const caller = await open("bg1");
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  expect(await ncs(caller.page)).toEqual([]); // เปิดหน้าเฉย ๆ = ไม่ส่งอะไร
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect.poll(() => ncs(caller.page)).toEqual([{ state: "active", video: false }]);
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  expect(await ncs(callee.page)).toEqual([]); // ยังไม่รับ = ยังไม่ได้ไมค์
  await callee.page.getByRole("button", { name: "รับสาย" }).click();
  await connected(caller.page);
  await connected(callee.page);
  expect(await ncs(callee.page)).toEqual([{ state: "active", video: false }]);
  // จอดับระหว่างสาย = ไม่ส่งซ้ำ · <video> ที่เล่นเสียงอีกฝั่งไม่ถูกหยุด
  await setVis(caller.page, "hidden");
  await caller.page.waitForTimeout(1500);
  expect(await caller.page.evaluate(() => (document.querySelector(".call-overlay video") as HTMLVideoElement | null)?.paused)).toBe(false);
  await setVis(caller.page, "visible");
  // เปิดกล้องกลางสาย → active + video · ปิด → active
  await caller.page.locator('.call-btn[title="เปิดกล้อง"]').click();
  await expect.poll(() => ncs(caller.page)).toEqual([{ state: "active", video: false }, { state: "active", video: true }]);
  // แอปกดวางจากแจ้งเตือน (ฝั่งรับ)
  await callee.page.evaluate(() => window.dispatchEvent(new Event("arena-call-hangup")));
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect((await ncs(callee.page)).at(-1)).toEqual({ state: "ended", video: false });
  expect((await ncs(caller.page)).at(-1)).toEqual({ state: "ended", video: false });
  expect(caller.errors.concat(callee.errors)).toEqual([]);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ได้ไมค์ตอนหน้าซ่อน = รอส่ง active จนหน้ากลับมา (Android ห้ามเริ่มไมค์จากพื้นหลัง) · ออกจากหน้าระหว่างสาย = ended", async () => {
  test.setTimeout(90_000);
  const callee = await open("bg2");
  const caller = await open("bg1");
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await setVis(callee.page, "hidden");
  await callee.page.getByRole("button", { name: "รับสาย" }).click();
  await connected(caller.page);
  await callee.page.waitForTimeout(1000);
  expect(await ncs(callee.page)).toEqual([]);
  await setVis(callee.page, "visible");
  await expect.poll(() => ncs(callee.page)).toEqual([{ state: "active", video: false }]);
  // ออกจากหน้า (ไปรายการแชท) ระหว่างสาย = ended
  await callee.page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  expect((await ncs(callee.page)).at(-1)).toEqual({ state: "ended", video: false });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ไม่มี ArenaAndroid (เว็บ/APK เก่า) = โทรได้ตามปกติ ไม่มี error", async () => {
  test.setTimeout(60_000);
  const callee = await open("bg2", false);
  const caller = await open("bg1", false);
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await callee.page.getByRole("button", { name: "รับสาย" }).click();
  await connected(caller.page);
  await caller.page.evaluate(() => window.dispatchEvent(new Event("arena-call-hangup")));
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect(caller.errors.concat(callee.errors)).toEqual([]);
  await caller.ctx.close();
  await callee.ctx.close();
});
