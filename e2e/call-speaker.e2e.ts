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

type Mode = "phone" | "phone-bt" | "desktop" | "ios" | "android";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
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
    userAgent: mode === "ios" ? IPHONE_UA : mode === "android" ? ANDROID_UA : undefined,
    hasTouch: mode === "android" || undefined,
  });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript((m: Mode) => {
    const w = window as unknown as { __sinks: string[] };
    w.__sinks = [];
    const md = navigator.mediaDevices;
    const real = md.enumerateDevices.bind(md);
    const mobile = m !== "desktop";
    // มือถือ = ไม่มี getDisplayMedia (แชร์จอไม่ได้) + กล้องหน้า/หลัง 2 ตัว · คอม = แชร์จอได้ (จอจำลองจาก canvas 720p/15fps)
    // android = มี API แต่ปฏิเสธทันทีแบบ Chrome/Samsung Android จริง · นับว่าถูกเรียกกี่ครั้ง (ต้อง 0)
    if (m === "android") {
      (window as unknown as { __gdm: number }).__gdm = 0;
      md.getDisplayMedia = async () => {
        (window as unknown as { __gdm: number }).__gdm++;
        throw new DOMException("Not supported", "NotAllowedError");
      };
    } else if (mobile) Reflect.deleteProperty(MediaDevices.prototype, "getDisplayMedia");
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
  for (const b of boxes) {
    expect(b.h).toBeGreaterThanOrEqual(44);
    expect(b.w).toBeGreaterThanOrEqual(44);
    expect(b.l).toBeGreaterThanOrEqual(0);
    expect(b.r).toBeLessThanOrEqual(384);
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
  await expect(caller.page.locator("[data-testid=call-hint]")).toHaveText("แชร์หน้าจอได้จากคอมพิวเตอร์");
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
  // ③ อีกฝั่งกดภาพ = ดูเต็มจอ + ซูม (ล้อเมาส์/ดับเบิลคลิก) · ปิดกลับมาสายเดิม
  await callee.page.locator(".call-remote").click();
  const viewer = callee.page.locator("[data-testid=screen-viewer]");
  await expect(viewer).toBeVisible();
  await expect.poll(() => callee.page.locator("[data-testid=screen-viewer-video]").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  const vb = (await viewer.boundingBox())!;
  expect(vb.width).toBe(callee.page.viewportSize()!.width); // ทับเต็มหน้า
  await viewer.dblclick({ position: { x: vb.width / 2, y: vb.height / 2 } });
  await expect(viewer).toHaveAttribute("data-zoom", "2.50");
  await callee.page.mouse.wheel(0, -200);
  await expect.poll(async () => Number(await viewer.getAttribute("data-zoom"))).toBeGreaterThan(2.5);
  await callee.page.screenshot({ path: `${SHOTS}/share-viewer-zoom-desktop.png` });
  await callee.page.locator("[data-testid=screen-viewer-close]").click();
  await expect(viewer).toHaveCount(0);
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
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
  expect(ids).toEqual(["call-speaker", "ปิดไมค์", "call-cam", "call-share", "ออกจากห้องเสียง"]);
  await s.page.locator(".voice [data-testid=call-share]").click(); // มือถือ: บอกชัด
  await expect(s.page.locator(".voice .err")).toHaveText("แชร์หน้าจอได้จากคอมพิวเตอร์");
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

test("#screen-share-desktop-only: Android (มี API แต่ปฏิเสธ) = ปุ่มจาง ไม่เรียก getDisplayMedia · บอกให้แชร์จากคอม · ดูจอที่คอมแชร์ได้เต็มจอ + ซูมสองนิ้ว/แตะสองครั้ง", async () => {
  const phone = await open("sb", roomPath(data().speakerDm), "android");
  await inRoom(phone.page);
  const pc = await open("sa", roomPath(data().speakerDm), "desktop", "th", 1366);
  await inRoom(pc.page);
  await pc.page.locator(".app-top button.ibtn-accent").first().click(); // คอมโทรเสียง
  await phone.page.locator(".call-overlay").getByRole("button", { name: "รับสาย" }).click();
  await expect(pc.page.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
  const share = phone.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "0");
  expect(Number(await share.evaluate((b) => getComputedStyle(b).opacity))).toBeLessThan(0.6);
  await share.click();
  await expect(phone.page.locator("[data-testid=call-hint]")).toHaveText("แชร์หน้าจอได้จากคอมพิวเตอร์");
  expect(await phone.page.evaluate(() => (window as unknown as { __gdm: number }).__gdm)).toBe(0);
  await expect(share).toHaveAttribute("aria-pressed", "false");
  await phone.page.screenshot({ path: `${SHOTS}/share-android-dim-384.png` });
  // คอมแชร์จอ → มือถือเห็น → แตะ = เต็มจอ
  await pc.page.locator("[data-testid=call-share]").click();
  await expect(pc.page.locator("[data-testid=call-share]")).toHaveAttribute("aria-pressed", "true");
  const remote = phone.page.locator(".call-remote");
  await expect.poll(() => remote.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  await remote.tap();
  const viewer = phone.page.locator("[data-testid=screen-viewer]");
  await expect(viewer).toBeVisible();
  const vb = (await viewer.boundingBox())!;
  expect(vb.width).toBe(384);
  expect(vb.height).toBeGreaterThanOrEqual(800);
  // แตะสองครั้ง = 2.5×
  await viewer.evaluate((el) => {
    for (const id of [11, 12]) {
      el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: id, pointerType: "touch", clientX: 190, clientY: 400, bubbles: true, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { pointerId: id, pointerType: "touch", clientX: 190, clientY: 400, bubbles: true, isPrimary: true }));
    }
  });
  await expect(viewer).toHaveAttribute("data-zoom", "2.50");
  // สองนิ้วถ่างออก = ซูมเพิ่ม (pointer events แบบ touch)
  await viewer.evaluate((el) => {
    const ev = (type: string, id: number, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: 400, bubbles: true, isPrimary: id === 1 }));
    ev("pointerdown", 1, 150);
    ev("pointerdown", 2, 230);
    ev("pointermove", 1, 110);
    ev("pointermove", 2, 270);
    ev("pointerup", 1, 110);
    ev("pointerup", 2, 270);
  });
  await expect.poll(async () => Number(await viewer.getAttribute("data-zoom"))).toBeGreaterThan(4);
  await phone.page.screenshot({ path: `${SHOTS}/share-viewer-zoom-android-384.png` });
  await phone.page.locator("[data-testid=screen-viewer-close]").tap();
  await expect(viewer).toHaveCount(0);
  await pc.page.locator(".call-btn.end").click();
  await pc.ctx.close();
  await phone.ctx.close();
});

