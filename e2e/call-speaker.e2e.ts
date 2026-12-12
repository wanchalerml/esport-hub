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

type Mode = "phone" | "phone-bt" | "desktop" | "ios";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + state ร่วม — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "sa" | "sb", path: string, mode: Mode, locale = "th", width = 384) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width, height: width > 800 ? 800 : 830 },
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
    userAgent: mode === "ios" ? IPHONE_UA : undefined,
  });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript((m: Mode) => {
    const w = window as unknown as { __sinks: string[] };
    w.__sinks = [];
    const md = navigator.mediaDevices;
    const real = md.enumerateDevices.bind(md);
    const mobile = m !== "desktop";
    // มือถือ = ไม่มี getDisplayMedia (แชร์จอไม่ได้) + กล้องหน้า/หลัง 2 ตัว · คอม = แชร์จอได้ (จอจำลองจาก canvas 720p/15fps)
    if (mobile) Reflect.deleteProperty(MediaDevices.prototype, "getDisplayMedia");
    else
      md.getDisplayMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 1280;
        c.height = 720;
        const g = c.getContext("2d")!;
        setInterval(() => {
          g.fillStyle = `hsl(${Date.now() % 360} 70% 50%)`;
          g.fillRect(0, 0, 1280, 720);
        }, 66);
        return c.captureStream(15);
      };
    const cams = async () => {
      const all = await real();
      if (!mobile) return all;
      return [...all, { deviceId: "back", label: "Back camera", kind: "videoinput", groupId: "b", toJSON() { return this; } } as MediaDeviceInfo];
    };
    if (m === "ios") {
      md.enumerateDevices = cams;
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
        ? [["default", "Default"], ["spk", "Speakerphone"], ["ear", "Earpiece"]]
        : m === "phone-bt"
          ? [["default", "Default"], ["spk", "Speakerphone"], ["ear", "Earpiece"], ["bt", "AirPods Pro (Bluetooth)"]]
          : [["default", "Default - Speakers (Realtek)"], ["spk", "Speakers (Realtek)"], ["usb", "Headphones (USB Audio)"]];
    md.enumerateDevices = async () => [
      ...(await cams()).filter((d) => d.kind !== "audiooutput"),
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
  const vw = await p.evaluate(() => innerWidth);
  for (const b of boxes) {
    expect(b.h).toBeGreaterThanOrEqual(44);
    expect(b.w).toBeGreaterThanOrEqual(44);
    expect(b.l).toBeGreaterThanOrEqual(0);
    expect(b.r).toBeLessThanOrEqual(vw);
  }
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
const labels = (p: Page) => p.locator(".call-overlay .call-actions > button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-testid") ?? b.textContent?.trim()));

test("โทรเสียง 1:1 (มือถือที่สลับได้): โทรออก/รับสาย/ระหว่างคุย มีลำโพง · เริ่มที่ลำโพงหู · แตะ = ลำโพง", async () => {
  const callee = await open("sb", "/home", "phone");
  await callee.page.waitForTimeout(1500); // realtime ต่อแล้ว
  const caller = await open("sa", roomPath(data().speakerDm), "phone");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toBeVisible();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพงหู");
  await expect(cs).toHaveAttribute("aria-pressed", "false");
  expect(await labels(caller.page)).toEqual(["call-speaker", "call-mute", "call-cam", "call-share", "วางสาย"]);
  await expect(caller.page.locator("[data-testid=call-cam]")).toHaveAttribute("aria-pressed", "false"); // โทรเสียง = กล้องปิด
  await expect(caller.page.locator("[data-testid=call-self]")).toHaveCount(0);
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
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("มือถือ + หูฟังบลูทูธ: แตะลำโพง = รายการ ลำโพง/ลำโพงหู/บลูทูธ → เลือกบลูทูธ", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "phone-bt");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพงหู");
  await expect(cs).toHaveAttribute("data-toggle", "0");
  await cs.click();
  const menu = caller.page.locator("[data-testid=audio-menu]");
  await expect(menu.locator(".audio-dev")).toHaveCount(4);
  await caller.page.screenshot({ path: `${SHOTS}/device-menu-384.png` });
  await menu.locator(".audio-dev[data-kind=bluetooth]").click();
  await expect(menu).toHaveCount(0);
  expect((await sinks(caller.page)).at(-1)).toBe("bt");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังบลูทูธ");
  await barFits(caller.page);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("โทรเสียง → กดกล้อง = วิดีโอทันทีไม่ต้องวางสาย · สลับกล้องหน้า/หลัง · ปิดกล้อง · มือถือกดแชร์จอ = บอกชัด", async () => {
  const callee = await open("sb", roomPath(data().speakerDm), "phone");
  await inRoom(callee.page);
  const caller = await open("sa", roomPath(data().speakerDm), "phone");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  await callee.page.locator(".call-overlay").getByRole("button", { name: "รับสาย" }).click();
  await expect(caller.page.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
  await expect(callee.page.locator(".call-remote")).toBeHidden();
  // มือถือ: แชร์จอไม่ได้ → ปุ่มยังอยู่ กดแล้วบอก
  const share = caller.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "0");
  await share.click();
  await expect(caller.page.locator("[data-testid=call-hint]")).toHaveText("แชร์จอได้จากคอมพิวเตอร์ หรือแอปที่ติดตั้ง (เร็ว ๆ นี้)");
  await caller.page.screenshot({ path: `${SHOTS}/share-unsupported-384.png` });
  // เปิดกล้องกลางสาย (renegotiate) → อีกฝั่งเห็นภาพ
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(caller.page.locator("[data-testid=call-cam]")).toHaveAttribute("aria-pressed", "true");
  await expect(caller.page.locator("[data-testid=call-self]")).toBeVisible();
  await expect(callee.page.locator(".call-remote")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => callee.page.locator(".call-remote").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(caller.page.locator(".call-overlay")).toBeVisible(); // สายเดิม ไม่ได้วาง
  // สลับกล้องหน้า/หลัง (มือถือมีกล้อง 2 ตัว)
  await caller.page.locator("[data-testid=call-flip]").click();
  await expect(caller.page.locator("[data-testid=call-self]")).toBeVisible();
  await barFits(caller.page);
  await caller.page.screenshot({ path: `${SHOTS}/voice-to-video-384.png` });
  await callee.page.screenshot({ path: `${SHOTS}/voice-to-video-callee-384.png` });
  // ปิดกล้อง → ภาพตัวเองหาย · อีกฝั่งกลับเป็นรูปโปรไฟล์
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(caller.page.locator("[data-testid=call-self]")).toHaveCount(0);
  await expect(callee.page.locator(".call-center")).toBeVisible({ timeout: 20_000 });
  // เปิดใหม่ = ใช้ช่องภาพเดิม (ไม่ renegotiate)
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(callee.page.locator(".call-remote")).toBeVisible({ timeout: 15_000 });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("คอม 1366px: แชร์จอระหว่างโทรเสียง 1:1 → อีกฝั่งเห็นจอ · หยุดแชร์ · เปิดกล้องได้หลังหยุดแชร์", async () => {
  const callee = await open("sb", roomPath(data().speakerDm), "desktop");
  await inRoom(callee.page);
  const caller = await open("sa", roomPath(data().speakerDm), "desktop", "th", 1366);
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  // ก่อนรับสาย: บอกว่าแชร์ได้หลังรับ
  await caller.page.locator("[data-testid=call-share]").click();
  await expect(caller.page.locator("[data-testid=call-hint]")).toHaveText("แชร์จอได้หลังอีกฝ่ายรับสาย");
  await callee.page.locator(".call-overlay").getByRole("button", { name: "รับสาย" }).click();
  await expect(caller.page.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
  const share = caller.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "1");
  await share.click();
  await expect(share).toHaveAttribute("aria-pressed", "true");
  await expect(share).toContainText("หยุดแชร์");
  await expect(caller.page.locator("[data-testid=call-cam]")).toBeDisabled();
  await expect.poll(() => callee.page.locator(".call-remote").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  await caller.page.screenshot({ path: `${SHOTS}/share-sharing-1366.png` });
  await callee.page.screenshot({ path: `${SHOTS}/share-callee-384.png` });
  await share.click();
  await expect(share).toHaveAttribute("aria-pressed", "false");
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(caller.page.locator("[data-testid=call-self]")).toBeVisible();
  await expect.poll(() => callee.page.locator(".call-remote").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  await caller.page.screenshot({ path: `${SHOTS}/desktop-cam-1366.png` });
  await caller.page.locator(".call-btn.end").click();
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
  const order = await labels(caller.page);
  expect(order.slice(0, 4)).toEqual(["call-speaker", "call-mute", "call-cam", "call-share"]);
  expect(order.at(-1)).toBe("วางสาย");
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("spk");
  await expect(caller.page.locator("[data-testid=call-cam]")).toHaveAttribute("aria-pressed", "true"); // วิดีโอ = กล้องเปิด
  await barFits(caller.page);
  await caller.page.screenshot({ path: `${SHOTS}/active-video-384.png` });
  await caller.page.locator("[data-testid=call-cam]").click();
  await expect(caller.page.locator("[data-testid=call-cam]")).toHaveAttribute("aria-pressed", "false");
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

for (const w of [360, 412]) {
  test(`#call-ui-polish ${w}px: แถบสถานะ 1 บรรทัด (แตะ = เต็ม) · ไมค์/กล้อง บอกสถานะด้วยไอคอน+สี+ป้าย`, async () => {
    const callee = await open("sb", roomPath(data().speakerDm), "phone", "th", w);
    await inRoom(callee.page);
    const caller = await open("sa", roomPath(data().speakerDm), "phone", "th", w);
    await inRoom(caller.page);
    await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
    const inc = callee.page.locator(".call-overlay");
    await expect(inc.getByRole("button", { name: "รับสาย" })).toBeVisible({ timeout: 10_000 });
    await inc.getByRole("button", { name: "รับสาย" }).click();
    const line = caller.page.locator(".call-overlay .call-status-line");
    await expect(line).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
    await expect(line).toContainText("MB", { timeout: 15_000 });
    await expect(line).not.toContainText("ข้อมูล"); // คำสั้น
    const lh = async () => line.evaluate((e) => e.getBoundingClientRect().height);
    expect(await lh()).toBeLessThanOrEqual(30); // 1 บรรทัด
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "true");
    await expect(line).toContainText("ข้อมูล");
    await line.click();
    await expect(line).toHaveAttribute("aria-expanded", "false");
    // ไมค์: เปิด = ไอคอนไมค์ พื้นใส · ปิด = ขีดคร่อม พื้นสว่าง + aria-pressed
    const mic = caller.page.locator("[data-testid=call-mute]");
    await expect(mic).toHaveText("ไมค์เปิด");
    await expect(mic).toHaveAttribute("aria-pressed", "false");
    await expect(mic.locator("svg")).toHaveAttribute("data-icon", "mic");
    await mic.click();
    await expect(mic).toHaveText("ไมค์ปิด");
    await expect(mic).toHaveAttribute("aria-pressed", "true");
    await expect(mic.locator("svg")).toHaveAttribute("data-icon", "mic-off");
    expect(await mic.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(255, 255, 255)");
    await expect(caller.page.locator("[data-testid=call-cam]")).toHaveText("กล้องปิด");
    await expect(caller.page.locator("[data-testid=call-cam] svg")).toHaveAttribute("data-icon", "video-off");
    await barFits(caller.page);
    await caller.page.screenshot({ path: `docs/review/call-ui-polish/active-voice-muted-${w}.png` });
    await caller.page.locator(".call-btn.end").click();
    await caller.ctx.close();
    await callee.ctx.close();
  });
}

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
  expect(ids).toEqual(["call-speaker", "ไมค์เปิด", "call-cam", "call-share", "ออกจากห้องเสียง"]); // #call-ui-polish: ป้าย = สถานะ
  await s.page.locator(".voice [data-testid=call-share]").click(); // มือถือ: บอกชัด
  await expect(s.page.locator(".voice .err")).toHaveText("แชร์จอได้จากคอมพิวเตอร์ หรือแอปที่ติดตั้ง (เร็ว ๆ นี้)");
  await sp.click();
  await expect(sp).toHaveAttribute("aria-pressed", "true");
  await s.page.locator(".voice [data-testid=call-cam]").click(); // กล้องในห้องเสียง (ขอสิทธิ์ตอนกด) + สลับหน้า/หลัง
  await expect(s.page.locator(".voice [data-testid=call-cam]")).toHaveAttribute("aria-pressed", "true");
  await s.page.locator(".voice [data-testid=call-flip]").click();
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
    await caller.page.locator("[data-testid=call-share]").click(); // แชร์จอบนมือถือ: บอกชัด 5 ภาษา
    await expect(caller.page.locator("[data-testid=call-hint]")).not.toBeEmpty();
    await caller.page.screenshot({ path: `${SHOTS}/share-hint-${locale}-384.png` });
    await caller.page.locator(".call-btn.end").click();
    await caller.ctx.close();
  });
}
