/**
 * #call-native-state (issue #197 PR B): บอกแอป Android ว่าอยู่ในสาย (foreground service กันเสียงหายตอนจอดับ)
 * window.ArenaAndroid.callState(JSON {state, video}) จำลองด้วยตัวเก็บค่า · แอปกดวางจากแจ้งเตือน = event "arena-call-hangup"
 * Chromium + ไมค์/กล้องจำลอง · คู่ ns1 → ns2 (serial · แยกจากคู่ bg ของ call-bg-keep)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { nsDm: string }).nsDm)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (ไมค์จำลอง) — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

type W = { __ncs: string[] };
async function open(who: "ns1" | "ns2", bridge = true) {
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
  const callee = await open("ns2");
  const caller = await open("ns1");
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
  const callee = await open("ns2");
  const caller = await open("ns1");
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
  // #call-bg-keep-fix2: ปิดหน้า (pagehide ไม่ใช่ bfcache) = วางสายด้วย → อีกฝั่งจบ
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 5000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ไม่มี ArenaAndroid (เว็บ/APK เก่า) = โทรได้ตามปกติ ไม่มี error", async () => {
  test.setTimeout(60_000);
  const callee = await open("ns2", false);
  const caller = await open("ns1", false);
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

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

test("earpiece: Android สายเสียงเริ่มลำโพง = earpiece false ตลอด (จอห้ามดับตอนแนบหน้า) · แตะเป็นแนบหู = true · แตะกลับ = false · __arenaShellBack ได้ก่อน (handled = จบ) · ไม่ handled = ในสาย background", async () => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/ns1.json`, permissions: ["camera", "microphone"], userAgent: ANDROID_UA, hasTouch: true });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    const w = window as unknown as W & { ArenaAndroid: { callState: (j: string) => void } };
    w.__ncs = [];
    w.ArenaAndroid = { callState: (j) => w.__ncs.push(j) };
    // Chrome Android: ไม่มี setSinkId · ไมค์ "อุปกรณ์สื่อสาร" Speakerphone / Headset earpiece (เหมือน call-speaker.e2e)
    Reflect.deleteProperty(HTMLMediaElement.prototype, "setSinkId");
    const md = navigator.mediaDevices;
    const real = md.enumerateDevices.bind(md);
    const gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c?: MediaStreamConstraints) => {
      if (c && typeof c.audio === "object" && c.audio.deviceId) {
        const rest = { ...c.audio };
        delete rest.deviceId;
        c = { ...c, audio: rest };
      }
      return gum(c);
    };
    const dev = (deviceId: string, label: string, kind: MediaDeviceKind) => ({ deviceId, label, kind, groupId: "g", toJSON() { return this; } }) as MediaDeviceInfo;
    md.enumerateDevices = async () => [
      ...(await real()).filter((d) => d.kind === "videoinput"),
      dev("default", "Default", "audioinput"),
      dev("sp", "Speakerphone", "audioinput"),
      dev("ep", "Headset earpiece", "audioinput"),
      dev("default", "", "audiooutput"),
    ];
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${dmPath()}`);
  await page.waitForSelector(".composer textarea");
  await page.locator(".app-top button.ibtn-accent").first().click();
  await expect(page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect.poll(async () => (await ncs(page)).at(-1)).toEqual({ state: "active", video: false, earpiece: false });
  expect((await ncs(page)).some((x) => (x as { earpiece?: boolean }).earpiece)).toBe(false);
  await page.locator(".call-overlay [data-testid=call-speaker]").click();
  await expect(page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await expect.poll(async () => (await ncs(page)).at(-1)).toEqual({ state: "active", video: false, earpiece: true });
  await page.locator(".call-overlay [data-testid=call-speaker]").click();
  await expect(page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect.poll(async () => (await ncs(page)).at(-1)).toEqual({ state: "active", video: false, earpiece: false });
  // ปุ่มย้อนกลับของแอป: shell ปิดของตัวเอง = handled · ไม่ได้ปิด = หน้าแชท (ในสาย = background)
  const back = () => page.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.() ?? "missing");
  await page.evaluate(() => ((window as unknown as { __arenaShellBack: () => string }).__arenaShellBack = () => "handled"));
  expect(await back()).toBe("handled");
  await page.evaluate(() => ((window as unknown as { __arenaShellBack: () => string }).__arenaShellBack = () => ""));
  expect(await back()).toBe("handled"); // จอโทรเต็ม = ย่อจอ (#call-minimize)
  await expect(page.getByTestId("call-mini")).toBeVisible();
  expect(await back()).toBe("background");
  await page.getByTestId("call-mini-end").click();
  await expect(page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect((await ncs(page)).at(-1)).toEqual({ state: "ended", video: false });
  expect(await back()).toBe("");
  await ctx.close();
});
