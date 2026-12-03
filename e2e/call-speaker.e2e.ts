/**
 * #esport-call-speaker: ปุ่มลำโพงในจอสายทุกแบบ · 384px · Chromium + กล้อง/ไมค์จำลอง
 * อุปกรณ์เสียงจำลอง 3 แบบ (เบราว์เซอร์จริงในเครื่อง dev ไม่มีลำโพงหู/บลูทูธ):
 * - phone   = มี setSinkId + แจ้ง ลำโพง/ลำโพงหู/บลูทูธ → สลับได้จริง
 * - desktop = มี setSinkId + ลำโพง/หูฟัง USB (ไม่มีลำโพงหู) → เมนูเลือกอุปกรณ์
 * - ios     = ไม่มี setSinkId (แบบ iPhone Safari) → ปุ่มยังอยู่ แตะ = คำแนะนำ
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-speaker";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { speakerDm: string; speakerGroup: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

type Mode = "phone" | "desktop" | "ios";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + state ร่วม — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "sa" | "sb", path: string, mode: Mode, locale = "th") {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: 384, height: 830 },
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
    userAgent: mode === "ios" ? IPHONE_UA : undefined,
  });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript((m: Mode) => {
    const w = window as unknown as { __sinks: string[] };
    w.__sinks = [];
    if (m === "ios") {
      Reflect.deleteProperty(HTMLMediaElement.prototype, "setSinkId"); // "setSinkId" in prototype = false แบบ iPhone Safari
      return;
    }
    Object.defineProperty(HTMLMediaElement.prototype, "setSinkId", {
      configurable: true,
      value(this: HTMLMediaElement & { _sink?: string }, id: string) {
        this._sink = id;
        w.__sinks.push(id);
        return Promise.resolve();
      },
    });
    Object.defineProperty(HTMLMediaElement.prototype, "sinkId", { configurable: true, get(this: { _sink?: string }) { return this._sink ?? ""; } });
    const outs =
      m === "phone"
        ? [["default", "Default"], ["spk", "Speakerphone"], ["ear", "Earpiece"], ["bt", "AirPods Pro (Bluetooth)"]]
        : [["default", "Default - Speakers (Realtek)"], ["spk", "Speakers (Realtek)"], ["usb", "Headphones (USB Audio)"]];
    const md = navigator.mediaDevices;
    const real = md.enumerateDevices.bind(md);
    md.enumerateDevices = async () => [
      ...(await real()).filter((d) => d.kind !== "audiooutput"),
      ...outs.map(([deviceId, label]) => ({ deviceId, label, kind: "audiooutput", groupId: "g", toJSON() { return this; } }) as MediaDeviceInfo),
    ];
  }, mode);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const inRoom = async (p: Page) => {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
};
const sinks = (p: Page) => p.evaluate(() => (window as unknown as { __sinks: string[] }).__sinks);
/** ปุ่มแถวล่าง: ≥44px · อยู่ในจอ 384 ทั้งหมด · ไม่ล้นแนวนอน */
async function barFits(p: Page, sel = ".call-actions") {
  const boxes = await p.locator(`${sel} button`).evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, h: r.height, w: r.width })));
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) {
    expect(b.h).toBeGreaterThanOrEqual(44);
    expect(b.w).toBeGreaterThanOrEqual(44);
    expect(b.l).toBeGreaterThanOrEqual(0);
    expect(b.r).toBeLessThanOrEqual(384);
  }
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
const labels = (p: Page) => p.locator(".call-overlay .call-actions > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-testid") ?? b.textContent?.trim()));

test("โทรเสียง 1:1 (มือถือที่สลับได้): โทรออก/รับสาย/ระหว่างคุย มีลำโพง · เริ่มที่ลำโพงหู · แตะ = ลำโพง · เมนูเลือกบลูทูธ", async () => {
  const callee = await open("sb", "/home", "phone");
  await callee.page.waitForTimeout(1500); // realtime ต่อแล้ว
  const caller = await open("sa", roomPath(data().speakerDm), "phone");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toBeVisible();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพงหู");
  await expect(cs).toHaveAttribute("aria-pressed", "false");
  expect(await labels(caller.page)).toEqual(["call-speaker", "speaker-menu-btn", "call-mute", "วางสาย"]);
  await barFits(caller.page);
  await caller.page.screenshot({ path: `${SHOTS}/outgoing-voice-384.png` });

  // สายเข้า (จอเต็ม ทุกหน้า): ลำโพง · ปฏิเสธ · รับสาย
  const ring = callee.page.locator(".ring-screen");
  await expect(ring).toBeVisible({ timeout: 5000 });
  await expect(ring.locator("[data-testid=call-speaker]")).toBeVisible();
  await barFits(callee.page, ".ring-screen .call-actions");
  await callee.page.screenshot({ path: `${SHOTS}/incoming-ring-384.png` });
  await ring.locator("[data-testid=call-speaker]").click(); // เลือกลำโพงไว้ก่อนรับ
  await expect(ring.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await ring.locator(".call-btn.ok").click();
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });
  // ฝั่งรับ: ค่าที่เลือกตอนสายเข้าถูกใช้กับสาย
  await expect(callee.page.locator(".call-overlay [data-testid=speaker-status]")).toHaveText("ลำโพง", { timeout: 10_000 });
  expect((await sinks(callee.page)).at(-1)).toBe("spk");

  // ฝั่งโทร: เสียงสายออกลำโพงหู → แตะ = ลำโพง
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("ear");
  await caller.page.screenshot({ path: `${SHOTS}/active-voice-earpiece-384.png` });
  await cs.click();
  await expect(cs).toHaveAttribute("aria-pressed", "true");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  expect((await sinks(caller.page)).at(-1)).toBe("spk");
  await caller.page.screenshot({ path: `${SHOTS}/active-voice-speaker-384.png` });
  // เมนูอุปกรณ์ → หูฟังบลูทูธ
  await caller.page.locator("[data-testid=speaker-menu-btn]").click();
  const menu = caller.page.locator("[data-testid=audio-menu]");
  await expect(menu).toBeVisible();
  await expect(menu.locator(".audio-dev")).toHaveCount(4);
  await caller.page.screenshot({ path: `${SHOTS}/device-menu-384.png` });
  await menu.locator(".audio-dev[data-kind=bluetooth]").click();
  await expect(menu).toHaveCount(0);
  expect((await sinks(caller.page)).at(-1)).toBe("bt");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพงหู"); // ไม่ใช่ลำโพง (ปุ่มกลับเป็นไม่กด)
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("วิดีโอคอล 1:1: เริ่มที่ลำโพง · เรียง ลำโพง · ปิดไมค์ · กล้อง · วางสาย · พอดี 384px", async () => {
  const callee = await open("sb", roomPath(data().speakerDm), "phone");
  await inRoom(callee.page);
  const caller = await open("sa", roomPath(data().speakerDm), "phone");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").nth(1).click(); // วิดีโอคอล
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  // รับสายในห้อง (DirectCall): ลำโพง · ปฏิเสธ · รับสาย
  const inc = callee.page.locator(".call-overlay");
  await expect(inc).toContainText("วิดีโอคอลเข้า", { timeout: 10_000 });
  await expect(inc.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await barFits(callee.page);
  await callee.page.screenshot({ path: `${SHOTS}/incoming-video-in-room-384.png` });
  await inc.getByRole("button", { name: "รับสาย" }).click();
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });
  const order = (await labels(caller.page)).filter((x) => x !== "speaker-menu-btn");
  expect(order.slice(0, 3)).toEqual(["call-speaker", "call-mute", "call-cam"]);
  expect(order.at(-1)).toBe("วางสาย");
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("spk");
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(caller.page.locator("[data-testid=call-cam]")).toHaveAttribute("aria-pressed", "true");
  await barFits(caller.page);
  await caller.page.screenshot({ path: `${SHOTS}/active-video-384.png` });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("iPhone Safari (สลับจากเว็บไม่ได้): ปุ่มลำโพงไม่หาย · แตะ = คำแนะนำศูนย์ควบคุม/AirPlay", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "ios");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toBeVisible();
  await expect(cs).toHaveAttribute("data-support", "none");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("อัตโนมัติ");
  await cs.click();
  await expect(caller.page.locator("[data-testid=audio-hint]")).toContainText("AirPlay");
  await caller.page.screenshot({ path: `${SHOTS}/ios-hint-384.png` });
  await caller.page.getByRole("button", { name: "ปิด", exact: true }).click();
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("คอม (ไม่มีลำโพงหู): แตะลำโพง = เมนูเลือก ลำโพง/หูฟัง USB", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "desktop");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toHaveAttribute("data-toggle", "0");
  await cs.click();
  const menu = caller.page.locator("[data-testid=audio-menu]");
  await expect(menu.locator(".audio-dev")).toHaveCount(3);
  await menu.locator(".audio-dev[data-kind=wired]").click();
  expect((await sinks(caller.page)).at(-1)).toBe("usb");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังสาย");
  await caller.page.screenshot({ path: `${SHOTS}/desktop-wired-384.png` });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("ห้องเสียง/โทรกลุ่ม: ลำโพง · ไมค์ · กล้อง · แชร์ · ออก — ลำโพงหู → ลำโพง (SFU จำลอง)", async () => {
  const s = await open("sa", roomPath(data().speakerGroup), "phone");
  // SFU จำลอง: publish คืน answer ปลอม → ข้าม setRemoteDescription ของ answer ปลอม
  await s.page.route("**/api/calls/voice/publish", (r) => r.fulfill({ json: { answer: { type: "answer", sdp: "MOCK" } } }));
  await s.page.evaluate(() => {
    const proto = RTCPeerConnection.prototype as unknown as { setRemoteDescription: (d?: RTCSessionDescriptionInit) => Promise<void> };
    const orig = proto.setRemoteDescription;
    proto.setRemoteDescription = function (this: RTCPeerConnection, d?: RTCSessionDescriptionInit) {
      return d?.sdp === "MOCK" ? Promise.resolve() : orig.call(this, d);
    };
  });
  await inRoom(s.page);
  await s.page.locator(".app-top").getByRole("button", { name: "โทรกลุ่ม" }).click(); // เปิดห้องเสียง + เข้าอัตโนมัติ
  const sp = s.page.locator(".voice [data-testid=call-speaker]");
  await expect(sp).toBeVisible({ timeout: 10_000 });
  await expect(sp).toHaveAttribute("aria-pressed", "false");
  const ids = await s.page.locator(".voice .inline button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-testid") ?? b.getAttribute("aria-label")));
  expect(ids[0]).toBe("call-speaker");
  expect(ids.at(-1)).toBe("ออกจากห้องเสียง");
  await sp.click();
  await expect(sp).toHaveAttribute("aria-pressed", "true");
  for (const b of await s.page.locator(".voice .inline button").evaluateAll((bs) => bs.map((x) => x.getBoundingClientRect().height))) expect(b).toBeGreaterThanOrEqual(44);
  await s.page.screenshot({ path: `${SHOTS}/voice-room-384.png` });
  await s.page.locator(".voice").getByRole("button", { name: "ออกจากห้องเสียง" }).click();
  await s.ctx.close();
});

for (const locale of ["en", "zh-Hans", "ko", "lo"]) {
  test(`ปุ่มลำโพง + คำแนะนำ 384px ${locale}`, async () => {
    const caller = await open("sa", roomPath(data().speakerDm), "ios", locale);
    await inRoom(caller.page);
    await caller.page.locator(".app-top button.ibtn-accent").first().click();
    const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
    await cs.click();
    await expect(caller.page.locator("[data-testid=audio-hint]")).toBeVisible();
    await barFits(caller.page);
    await caller.page.screenshot({ path: `${SHOTS}/ios-hint-${locale}-384.png` });
    await caller.page.locator("[data-testid=audio-menu] .btn").last().click();
    await caller.page.locator(".call-btn.end").click();
    await caller.ctx.close();
  });
}
