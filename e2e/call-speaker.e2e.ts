/**
 * #esport-call-speaker: ปุ่มลำโพงในจอสายทุกแบบ · 384px · Chromium + กล้อง/ไมค์จำลอง
 * อุปกรณ์เสียงจำลอง (เบราว์เซอร์จริงในเครื่อง dev ไม่มีหูฟังโทรศัพท์/บลูทูธ):
 * - phone      = มี setSinkId + แจ้ง ลำโพง/หูฟังโทรศัพท์ → แตะสลับ
 * - phone-bt   = + หูฟังบลูทูธ → เริ่มที่บลูทูธ · แตะสลับ · ลูกศร = รายการ
 * - desktop    = มี setSinkId + ลำโพง/หูฟัง USB → แตะสลับ ลำโพง ↔ หูฟัง
 * - android    = Chrome Android จริง: ไม่มี setSinkId · audiooutput มีแค่ default · ไมค์ "อุปกรณ์สื่อสาร" Speakerphone/Headset earpiece
 *                (#call-audio-output: เลือกไมค์ = สลับเสียงออก — ดู src/lib/audio-output.ts)
 * - android-bt = + Bluetooth headset
 * - ios-session = iPhone Safari 16.4+: navigator.audioSession → แตะสลับ playback ↔ play-and-record
 * - ios        = ไม่มีทางสลับ → ไม่มีปุ่ม (ไม่มีแผ่นทางตัน)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { closeMore, openMore } from "./call-more";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-speaker";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { speakerDm: string; speakerGroup: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

type Mode = "phone" | "phone-bt" | "desktop" | "android" | "android-bt" | "ios" | "ios-session";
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
    userAgent: mode.startsWith("ios") ? IPHONE_UA : mode.startsWith("android") ? ANDROID_UA : undefined,
    hasTouch: mode.startsWith("android") || undefined,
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
    if (m === "ios" || m === "ios-session") {
      const ww = w as unknown as { __ins: string[] };
      ww.__ins = ["iPhone Microphone"];
      md.enumerateDevices = async () => [
        ...(await cams()).filter((d) => d.kind === "videoinput"),
        ...ww.__ins.map((label) => ({ deviceId: label, label, kind: "audioinput", groupId: "g", toJSON() { return this; } }) as MediaDeviceInfo),
      ];
      Reflect.deleteProperty(HTMLMediaElement.prototype, "setSinkId"); // "setSinkId" in prototype = false แบบ iPhone Safari
      if (m === "ios-session") {
        // บันทึกทุกค่าที่ถูกตั้ง: ระหว่างสายห้ามเป็น "playback" (หมวดที่ไม่มีไมค์)
        const set: string[] = [];
        const ses = { get type() { return set.at(-1) ?? "auto"; }, set type(v: string) { set.push(v); } };
        (w as unknown as { __session: string[] }).__session = set;
        Object.defineProperty(navigator, "audioSession", { configurable: true, get: () => ses });
      }
      return;
    }
    if (m === "android" || m === "android-bt") {
      // Chrome Android: ไม่มี setSinkId · ออกมีแค่ default · ไมค์สื่อสาร (ชื่อคงที่จาก Chromium) · เลือกไมค์ = บันทึกใน __routes
      Reflect.deleteProperty(HTMLMediaElement.prototype, "setSinkId");
      const ww = w as unknown as { __routes: string[]; __ins: string[][] };
      ww.__routes = [];
      ww.__ins = [["default", "Default"], ["sp", "Speakerphone"], ["ep", "Headset earpiece"], ...(m === "android-bt" ? [["bt", "Bluetooth headset"]] : [])];
      const gum = md.getUserMedia.bind(md);
      md.getUserMedia = async (c?: MediaStreamConstraints) => {
        if (c && typeof c.audio === "object" && c.audio.deviceId) {
          const d = c.audio.deviceId as { exact?: string } | string;
          ww.__routes.push(typeof d === "string" ? d : (d.exact ?? ""));
          const rest = { ...c.audio };
          delete rest.deviceId;
          c = { ...c, audio: rest };
        }
        return gum(c);
      };
      md.enumerateDevices = async () => [
        ...(await cams()).filter((d) => d.kind !== "audiooutput" && d.kind !== "audioinput"),
        ...ww.__ins.map(([deviceId, label]) => ({ deviceId, label, kind: "audioinput", groupId: "g", toJSON() { return this; } }) as MediaDeviceInfo),
        { deviceId: "default", label: "", kind: "audiooutput", groupId: "", toJSON() { return this; } } as MediaDeviceInfo,
      ];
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
const routes = (p: Page) => p.evaluate(() => (window as unknown as { __routes: string[] }).__routes);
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

test("โทรเสียง 1:1 (มือถือที่สลับได้): โทรออก/รับสาย/ระหว่างคุย มีลำโพง · ทุกสายเริ่มที่ลำโพง · เลือกแนบหูตอนสายเข้า = แนบหู · แตะสลับได้", async () => {
  const callee = await open("sb", "/home", "phone");
  await callee.page.waitForTimeout(1500); // realtime ต่อแล้ว
  const caller = await open("sa", roomPath(data().speakerDm), "phone");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toBeVisible();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect(cs).toHaveAttribute("aria-pressed", "true");
  await expect(caller.page.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker");
  expect(await labels(caller.page)).toEqual(["call-speaker", "call-mute", "call-cam", "call-more", "วางสาย"]);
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
  await expect(ring.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง"); // ปุ่มบอกตรงกับที่สายจะเริ่ม
  await ring.locator("[data-testid=call-speaker]").click(); // เลือกแนบหูไว้ก่อนรับ
  await expect(ring.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await ring.locator(".call-btn.ok").click();
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });
  // ฝั่งรับ: ค่าที่เลือกตอนสายเข้าถูกใช้กับสาย
  await expect(callee.page.locator(".call-overlay [data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์", { timeout: 10_000 });
  expect((await sinks(callee.page)).at(-1)).toBe("ear");
  await expect(callee.page.getByTestId("call-out")).toHaveAttribute("data-kind", "earpiece");

  // ฝั่งโทร: เริ่มที่ลำโพง → แตะ = แนบหู → แตะอีกที = ลำโพง
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("spk");
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  expect((await sinks(caller.page)).at(-1)).toBe("ear");
  await caller.page.screenshot({ path: `${SHOTS}/active-voice-earpiece-384.png` });
  await cs.click();
  await expect(cs).toHaveAttribute("aria-pressed", "true");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  expect((await sinks(caller.page)).at(-1)).toBe("spk");
  await caller.page.screenshot({ path: `${SHOTS}/active-voice-speaker-384.png` });
  // #photo-viewer ข้อ 2: ปุ่มย้อนกลับของแอประหว่างสาย = "background" (แอปพับไปพื้นหลัง) · สายไม่หลุดทั้งสองฝั่ง
  // #call-minimize: จอโทรเต็ม = ย่อจอก่อน (handled) แล้วครั้งถัดไป = background
  for (const x of [caller.page, callee.page]) {
    const back = () => x.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.());
    expect(await back()).toBe("handled");
    await expect(x.getByTestId("call-mini")).toBeVisible();
    expect(await back()).toBe("background");
    await x.getByTestId("call-expand").click();
  }
  await caller.page.waitForTimeout(1000);
  await expect(caller.page.locator(".call-overlay .call-btn.end")).toBeVisible();
  await expect(callee.page.locator(".call-overlay")).toBeVisible();
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("มือถือ + หูฟังบลูทูธ: เริ่มที่บลูทูธ · แตะ = ลำโพง ↔ บลูทูธ · ลูกศร = รายการ 4 ตัว → เลือกหูฟังโทรศัพท์", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "phone-bt");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังบลูทูธ");
  await expect(cs).toHaveAttribute("data-toggle", "1");
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("bt");
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  expect((await sinks(caller.page)).at(-1)).toBe("spk");
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังบลูทูธ");
  await caller.page.locator("[data-testid=audio-more]").click();
  const menu = caller.page.locator("[data-testid=audio-menu]");
  await expect(menu.locator(".audio-dev")).toHaveCount(4);
  await caller.page.screenshot({ path: `${SHOTS}/device-menu-384.png` });
  await menu.locator(".audio-dev[data-kind=earpiece]").click();
  await expect(menu).toHaveCount(0);
  expect((await sinks(caller.page)).at(-1)).toBe("ear");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  // กดค้าง = รายการ (ไม่สลับ)
  const box = (await cs.boundingBox())!;
  await caller.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await caller.page.mouse.down();
  await caller.page.waitForTimeout(700);
  await caller.page.mouse.up();
  await expect(menu).toBeVisible();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await caller.page.keyboard.press("Escape");
  await menu.locator(".btn").last().click().catch(() => {});
  await barFits(caller.page);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("Android Chrome (ไม่มี setSinkId): สายเสียงเริ่มลำโพง (ไมค์ Speakerphone) · แตะ = แนบหู (ไมค์ Headset earpiece) · ปิดไมค์ยังได้ · แนบหูที่เลือกไว้ไม่ติดไปสายใหม่", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "android");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(cs).toHaveAttribute("data-support", "route");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect.poll(() => routes(caller.page)).toEqual(["sp"]);
  await expect(cs).toHaveAttribute("aria-pressed", "true");
  await caller.page.screenshot({ path: `${SHOTS}/android-speaker-384.png` });
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  expect((await routes(caller.page)).at(-1)).toBe("ep");
  await caller.page.screenshot({ path: `${SHOTS}/android-earpiece-384.png` });
  // ปิดไมค์หลังสลับ = ปิดแทร็กใหม่ (ไม่ใช่ตัวเก่า) · สลับกลับยังปิดไมค์อยู่
  await caller.page.locator("[data-testid=call-mute]").click();
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect(caller.page.locator("[data-testid=call-mute]")).toHaveAttribute("aria-pressed", "true");
  await cs.click(); // จบสายที่แนบหู → สายถัดไปยังเริ่มที่ลำโพง
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await barFits(caller.page);
  await caller.page.locator(".call-btn.end").click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.page.evaluate(() => ((window as unknown as { __routes: string[] }).__routes.length = 0));
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(caller.page.locator(".call-overlay [data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect.poll(() => routes(caller.page)).toEqual(["sp"]);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("Android + ต่อบลูทูธระหว่างสาย: devicechange → ย้ายไปบลูทูธเอง · ลูกศร = ลำโพง/หูฟังโทรศัพท์/บลูทูธ", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "android");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").nth(1).click(); // วิดีโอคอล = ลำโพง
  await expect(caller.page.locator(".call-overlay [data-testid=speaker-status]")).toHaveText("ลำโพง");
  await expect.poll(async () => (await routes(caller.page)).at(-1)).toBe("sp");
  await caller.page.evaluate(() => {
    (window as unknown as { __ins: string[][] }).__ins.push(["bt", "Bluetooth headset"]);
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังบลูทูธ");
  expect((await routes(caller.page)).at(-1)).toBe("bt");
  await caller.page.locator("[data-testid=audio-more]").click();
  const menu = caller.page.locator("[data-testid=audio-menu]");
  await expect(menu.locator(".audio-dev")).toHaveCount(3);
  await caller.page.screenshot({ path: `${SHOTS}/android-bt-menu-384.png` });
  await menu.locator(".audio-dev[data-kind=speaker]").click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  // เลือกแนบหูเอง → ต่อบลูทูธใหม่ = บลูทูธ → บลูทูธหลุด = กลับแนบหูที่เลือกไว้ ไม่ใช่ลำโพงดังกลางที่คน
  const ins = (list: string[][]) => caller.page.evaluate((l) => {
    (window as unknown as { __ins: string[][] }).__ins = l;
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  }, list);
  const two = [["default", "Default"], ["sp", "Speakerphone"], ["ep", "Headset earpiece"]];
  await ins(two);
  await caller.page.locator(".call-overlay [data-testid=call-speaker]").click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await ins([...two, ["bt2", "Bluetooth headset"]]);
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังบลูทูธ");
  await ins(two);
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังโทรศัพท์");
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("#call-out-default iPhone: ออกลำโพงโดยไม่แตะ audioSession (playback = ไมค์ดับ) · ไมค์ยังทำงาน + กันเสียงสะท้อน · ต่อบลูทูธ = ป้ายเปลี่ยนตาม", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "ios-session");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const line = caller.page.getByTestId("call-out");
  await expect(line).toHaveAttribute("data-kind", "speaker");
  await caller.page.waitForTimeout(1000);
  expect(await caller.page.evaluate(() => (window as unknown as { __session: string[] }).__session)).not.toContain("playback");
  await expect(caller.page.locator(".call-overlay [data-testid=call-speaker]")).toHaveCount(0); // Safari รุ่นนี้สลับจากเว็บไม่ได้จริง
  await caller.page.screenshot({ path: `${SHOTS}/ios-speaker-384.png` });
  await caller.page.evaluate(() => {
    (window as unknown as { __ins: string[] }).__ins.push("AirPods Pro");
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await expect(line).toHaveAttribute("data-kind", "auto"); // มีหูฟังต่ออยู่แต่ไม่รู้ว่าระบบใช้ตัวไหน = ไม่เดา
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("เบราว์เซอร์ที่สลับไม่ได้ (iPhone เก่า/เบราว์เซอร์ในแอป): ไม่มีปุ่มลำโพง · ไม่มีแผ่นทางตัน", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "ios");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(caller.page.locator(".call-overlay [data-testid=call-mute]")).toBeVisible();
  await expect(caller.page.locator(".call-overlay [data-testid=call-speaker]")).toHaveCount(0);
  expect(await labels(caller.page)).toEqual(["call-mute", "call-cam", "call-more", "วางสาย"]);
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
  await openMore(caller.page);
  const share = caller.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "0");
  await share.click();
  await expect(caller.page.locator("[data-testid=call-hint]")).toHaveText("แชร์จอได้จากคอมพิวเตอร์ หรือแอปที่ติดตั้ง (เร็ว ๆ นี้)");
  await caller.page.screenshot({ path: `${SHOTS}/share-unsupported-384.png` });
  await closeMore(caller.page);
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
  await openMore(caller.page);
  await caller.page.locator("[data-testid=call-share]").click();
  await expect(caller.page.locator("[data-testid=call-hint]")).toHaveText("แชร์จอได้หลังอีกฝ่ายรับสาย");
  await callee.page.locator(".call-overlay").getByRole("button", { name: "รับสาย" }).click();
  await expect(caller.page.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
  const share = caller.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "1");
  await share.click();
  await expect(caller.page.getByTestId("call-more-sheet")).toHaveCount(0); // แชร์แล้วกลับไปหน้าสายเอง
  await openMore(caller.page);
  await expect(share).toHaveAttribute("aria-pressed", "true");
  await expect(share).toContainText("หยุดแชร์");
  await closeMore(caller.page);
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
  await openMore(caller.page);
  await share.click();
  await expect(share).toHaveAttribute("aria-pressed", "false");
  await closeMore(caller.page);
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
  expect(order.slice(0, 4)).toEqual(["call-speaker", "call-mute", "call-cam", "call-more"]);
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
    expect(await mic.locator(".cb-ic").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(255, 198, 41)"); // #call-ui: พื้นสว่าง = เหลือง
    await expect(caller.page.getByTestId("call-muted-note")).toBeVisible();
    await expect(caller.page.locator("[data-testid=call-cam]")).toHaveText("กล้องปิด");
    await expect(caller.page.locator("[data-testid=call-cam] svg")).toHaveAttribute("data-icon", "video-off");
    await barFits(caller.page);
    await caller.page.screenshot({ path: `docs/review/call-ui-polish/active-voice-muted-${w}.png` });
    await caller.page.locator(".call-btn.end").click();
    await caller.ctx.close();
    await callee.ctx.close();
  });
}

test("คอม: ลำโพง + หูฟัง USB → เริ่มที่หูฟัง · แตะ = ลำโพง ↔ หูฟัง", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "desktop");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  const cs = caller.page.locator(".call-overlay [data-testid=call-speaker]");
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังมีสาย");
  await expect.poll(async () => (await sinks(caller.page)).at(-1)).toBe("usb");
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("ลำโพง");
  expect((await sinks(caller.page)).at(-1)).toBe("spk");
  await expect(caller.page.locator("[data-testid=audio-more]")).toHaveCount(0); // 2 อุปกรณ์ = ปุ่มเดียวพอ ไม่มีรายการ
  await cs.click();
  await expect(caller.page.locator("[data-testid=speaker-status]")).toHaveText("หูฟังมีสาย");
  expect((await sinks(caller.page)).at(-1)).toBe("usb");
  await caller.page.screenshot({ path: `${SHOTS}/desktop-wired-384.png` });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
});

test("ห้องเสียง/โทรกลุ่ม: ลำโพง · ไมค์ · กล้อง · แชร์ · ออก — เริ่มที่ลำโพง → แตะ = แนบหู (SFU จำลอง)", async () => {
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
  await expect(sp).toHaveAttribute("aria-pressed", "true");
  const ids = await s.page.locator(".voice .inline button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-testid") ?? b.getAttribute("aria-label")));
  expect(ids).toEqual(["call-speaker", "ไมค์เปิด", "call-cam", "call-share", "ออกจากห้องเสียง"]); // #call-ui-polish: ป้าย = สถานะ
  await s.page.locator(".voice [data-testid=call-share]").click(); // มือถือ: บอกชัด
  await expect(s.page.locator(".voice .err")).toHaveText("แชร์จอได้จากคอมพิวเตอร์ หรือแอปที่ติดตั้ง (เร็ว ๆ นี้)");
  await sp.click();
  await expect(sp).toHaveAttribute("aria-pressed", "false");
  await s.page.locator(".voice [data-testid=call-cam]").click(); // กล้องในห้องเสียง (ขอสิทธิ์ตอนกด) + สลับหน้า/หลัง
  await expect(s.page.locator(".voice [data-testid=call-cam]")).toHaveAttribute("aria-pressed", "true");
  await s.page.locator(".voice [data-testid=call-flip]").click();
  for (const b of await s.page.locator(".voice .inline button").evaluateAll((bs) => bs.map((x) => x.getBoundingClientRect().height))) expect(b).toBeGreaterThanOrEqual(44);
  await s.page.screenshot({ path: `${SHOTS}/voice-room-384.png` });
  await s.page.locator(".voice").getByRole("button", { name: "ออกจากห้องเสียง" }).click();
  await s.ctx.close();
});

for (const locale of ["en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`ปุ่มลำโพง + รายการอุปกรณ์ 384px ${locale}`, async () => {
    const caller = await open("sa", roomPath(data().speakerDm), "android-bt", locale);
    await inRoom(caller.page);
    await caller.page.locator(".app-top button.ibtn-accent").first().click();
    await expect(caller.page.locator(".call-overlay [data-testid=call-speaker]")).toBeVisible();
    await caller.page.locator("[data-testid=audio-more]").click();
    await expect(caller.page.locator("[data-testid=audio-menu] .audio-dev")).toHaveCount(3);
    expect(await caller.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await caller.page.screenshot({ path: `${SHOTS}/audio-menu-${locale}-384.png` });
    await caller.page.locator("[data-testid=audio-menu] .btn").last().click();
    await barFits(caller.page);
    await openMore(caller.page);
    await caller.page.locator("[data-testid=call-share]").click(); // แชร์จอบนมือถือ: บอกชัดทุกภาษา
    await expect(caller.page.locator("[data-testid=call-hint]")).not.toBeEmpty();
    await caller.page.screenshot({ path: `${SHOTS}/share-hint-${locale}-384.png` });
    await caller.page.locator(".call-btn.end").click();
    await caller.ctx.close();
  });
}

test("#screen-share-desktop-only: Android (มี API แต่ปฏิเสธ) = ไม่เรียก getDisplayMedia · บอกวิธีที่ทำได้ · ดูจอที่คอมแชร์ได้เต็มจอ + ซูมสองนิ้ว/แตะสองครั้ง", async () => {
  const phone = await open("sb", roomPath(data().speakerDm), "android");
  await inRoom(phone.page);
  const pc = await open("sa", roomPath(data().speakerDm), "desktop", "th", 1366);
  await inRoom(pc.page);
  await pc.page.locator(".app-top button.ibtn-accent").first().click(); // คอมโทรเสียง
  await phone.page.locator(".call-overlay").getByRole("button", { name: "รับสาย" }).click();
  await expect(pc.page.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 15_000 });
  await openMore(phone.page);
  const share = phone.page.locator("[data-testid=call-share]");
  await expect(share).toHaveAttribute("data-support", "0"); // ปุ่มไม่ซ่อน ไม่จาง (main: บอกวิธีที่ทำได้จริงแทน · shotHint)
  await share.click();
  await expect(phone.page.locator("[data-testid=call-hint]")).toContainText("คอมพิวเตอร์");
  expect(await phone.page.evaluate(() => (window as unknown as { __gdm: number }).__gdm)).toBe(0);
  await expect(share).toHaveAttribute("aria-pressed", "false");
  await phone.page.screenshot({ path: `${SHOTS}/share-android-dim-384.png` });
  await closeMore(phone.page);
  // คอมแชร์จอ → มือถือเห็น → แตะ = เต็มจอ
  await openMore(pc.page);
  await pc.page.locator("[data-testid=call-share]").click();
  await expect(pc.page.getByTestId("call-more-sheet")).toHaveCount(0);
  await openMore(pc.page);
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


// ── #call-no-sound (issue #290): ต่อติดแล้วต้องได้ยิน · ไม่ได้ยิน = รู้สาเหตุ ──
type Snd = { __tracks: MediaStreamTrack[]; __slow: number; __noPlay: boolean };
/** play = ระบบไม่ยอมให้เล่นเอง (ต้องแตะก่อน) · silent = ไมค์ส่งแต่ความเงียบ · slow = สลับไมค์ใช้เวลากี่ ms */
function rig(o: { play?: boolean; silent?: boolean; slow?: number }) {
  const w = window as unknown as Snd;
  w.__tracks = [];
  w.__slow = o.slow ?? 0;
  w.__noPlay = !!o.play;
  const md = navigator.mediaDevices;
  const gum = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    if (c && typeof c.audio === "object" && c.audio.deviceId && w.__slow) await new Promise((r) => setTimeout(r, w.__slow));
    let s = await gum(c);
    if (o.silent) {
      const ac = new AudioContext();
      const [src, mute, out] = [ac.createOscillator(), ac.createGain(), ac.createMediaStreamDestination()];
      mute.gain.value = 0;
      src.connect(mute).connect(out);
      src.start();
      await ac.resume();
      s = out.stream;
    }
    w.__tracks.push(...s.getAudioTracks());
    return s;
  };
  if (!o.play) return;
  const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "srcObject")!;
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", {
    ...d,
    set(this: HTMLMediaElement, v) {
      if (w.__noPlay) this.autoplay = false;
      d.set!.call(this, v);
    },
  });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    return w.__noPlay ? Promise.reject(new DOMException("no gesture", "NotAllowedError")) : play.call(this);
  };
}
async function connect(a: Parameters<typeof rig>[0], b: Parameters<typeof rig>[0], wait = true) {
  const codes: Record<"a" | "b", string[]> = { a: [], b: [] };
  const mk = async (who: "sa" | "sb", o: Parameters<typeof rig>[0], list: string[]) => {
    const x = await open(who, "/home", "android");
    x.page.on("request", (r) => r.url().endsWith("/api/client-errors") && list.push((r.postDataJSON() as { code: string }).code));
    await x.ctx.addInitScript(rig, o);
    await x.page.goto(`${BASE}${roomPath(data().speakerDm)}`);
    await inRoom(x.page);
    return x;
  };
  const callee = await mk("sb", b, codes.b);
  const caller = await mk("sa", a, codes.a);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await callee.page.locator(".call-overlay .call-btn.ok").click({ timeout: 15_000 });
  if (wait) for (const x of [caller, callee]) await expect(x.page.locator(".call-overlay")).toHaveAttribute("data-phase", "active", { timeout: 20_000 });
  const close = async () => {
    await caller.page.locator(".call-btn.end").click({ timeout: 2000 }).catch(() => {});
    await caller.ctx.close();
    await callee.ctx.close();
  };
  return { caller: caller.page, callee: callee.page, codes, close };
}
const paused = (p: Page) => p.getByTestId("call-remote").evaluate((v: HTMLVideoElement) => v.paused);
const liveMics = (p: Page) => p.evaluate(() => (window as unknown as Snd).__tracks.filter((t) => t.readyState === "live").length);

test("#call-no-sound: เครื่องไม่ยอมเล่นเสียงตอนต่อติด = ปุ่มเปิดเสียงขึ้นทันที → แตะแล้วดัง · ระบบหยุดเสียงกลางสาย = เล่นต่อเอง", async () => {
  const c = await connect({}, { play: true });
  const btn = c.callee.getByTestId("call-resume");
  await expect(btn).toBeVisible({ timeout: 4000 });
  await expect(c.caller.getByTestId("call-resume")).toHaveCount(0);
  await expect.poll(() => c.codes.b.some((x) => x.startsWith("player_stopped:"))).toBe(true);
  await c.callee.screenshot({ path: `${SHOTS}/no-sound-resume-384.png` });
  await c.callee.evaluate(() => ((window as unknown as Snd).__noPlay = false));
  await btn.click();
  await expect(btn).toHaveCount(0);
  expect(await paused(c.callee)).toBe(false);
  await c.caller.getByTestId("call-remote").evaluate((v: HTMLVideoElement) => v.pause());
  await expect.poll(() => paused(c.caller)).toBe(false);
  await c.close();
});

test("#call-no-sound: ไมค์อีกฝั่งเงียบ = รหัสแยกจากเสียงปกติ · บอกทางเสียงออกบนจอ", async () => {
  const c = await connect({}, { silent: true });
  await expect(c.caller.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker");
  await expect.poll(() => c.codes.a, { timeout: 15_000 }).toContain("info:peer_quiet:spk");
  await expect.poll(() => c.codes.b, { timeout: 5000 }).toContain("info:sound_ok:spk");
  await expect.poll(() => c.codes.b).toContain("info:mic_zero");
  // เงียบสนิทแต่ไมค์ยังทำงาน = อาจแค่ไม่ได้พูด → ไม่เตือน (#mic-quiet-tip ข้อ 3)
  await c.callee.waitForTimeout(6000);
  await expect(c.callee.getByTestId("mic-tip")).toHaveCount(0);
  await c.caller.locator(".call-overlay [data-testid=call-speaker]").click();
  await expect(c.caller.getByTestId("call-out")).toHaveAttribute("data-kind", "earpiece");
  await c.caller.screenshot({ path: `${SHOTS}/no-sound-ear-384.png` });
  await c.close();
});

test("#call-no-sound: สลับไมค์ช้ากว่า 2 วิระหว่างต่อ = เสียงยังไปถึง · ไมค์เดียว · วางก่อนสลับเสร็จ = ไม่มีไมค์ค้าง", async () => {
  const c = await connect({}, { slow: 5000 });
  await expect(c.callee.getByTestId("call-out")).toHaveAttribute("data-kind", "auto"); // ยังสลับไม่เสร็จ = ไม่อ้างว่าออกลำโพง
  await expect(c.callee.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker", { timeout: 10_000 });
  expect(await liveMics(c.callee)).toBe(1);
  await expect.poll(() => c.codes.a, { timeout: 15_000 }).toContain("info:sound_ok:spk");
  // สลับอีกครั้งแล้วอีกฝั่งวางก่อนเสร็จ
  await c.callee.evaluate(() => ((window as unknown as Snd).__slow = 2500));
  await c.callee.locator(".call-overlay [data-testid=call-speaker]").click();
  await c.caller.locator(".call-btn.end").click();
  await expect(c.callee.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await c.callee.waitForTimeout(3000);
  expect(await liveMics(c.callee)).toBe(0);
  await c.close();
});

test("#call-out-default: รับสายตอนปิดแอป (?answer= ไม่ผ่านจอสายเข้า) = ลำโพง · ค่าแนบหูที่จำไว้/ที่เลือกไว้ของสายอื่นไม่ใช้ · เปิดไมค์ตัวที่สองไม่ติดครั้งแรก = ลองอีกครั้ง · ไมค์ใหม่ยังกันเสียงสะท้อน", async () => {
  const caller = await open("sa", roomPath(data().speakerDm), "android");
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  let id = "";
  const callee = await open("sb", "/home", "android");
  await expect.poll(async () => (id = await callee.page.evaluate(async () => ((await (await fetch("/chat/api/calls/incoming")).json()) as { calls: { call_id: string }[] }).calls[0]?.call_id ?? ""))).not.toBe("");
  await callee.ctx.addInitScript(rig, {});
  await callee.ctx.addInitScript(() => {
    localStorage.setItem("arena:audio-out", JSON.stringify({ voice: "earpiece", video: "earpiece" }));
    sessionStorage.setItem("arena:audio-next", JSON.stringify({ speaker: false, id: "other-call", at: Date.now() }));
    const md = navigator.mediaDevices;
    const gum = md.getUserMedia.bind(md);
    let n = 0;
    md.getUserMedia = (c) => (c && typeof c.audio === "object" && c.audio.deviceId && !n++ ? Promise.reject(new DOMException("busy", "NotReadableError")) : gum(c));
  });
  await callee.page.goto(`${BASE}${roomPath(data().speakerDm)}?answer=${encodeURIComponent(id)}`);
  await expect(callee.page.locator(".call-overlay")).toHaveAttribute("data-phase", "active", { timeout: 20_000 });
  await expect(callee.page.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker", { timeout: 10_000 });
  expect((await routes(callee.page)).at(-1)).toBe("sp");
  expect(await liveMics(callee.page)).toBe(1);
  expect(await callee.page.evaluate(() => (window as unknown as Snd).__tracks.find((t) => t.readyState === "live")!.getSettings().echoCancellation)).toBeTruthy();
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

// ── #mic-quiet-tip (issue #293) ──
const MIC = "docs/review/mic-quiet-tip";
const myMic = (p: Page) => p.evaluate(() => (window as unknown as Snd).__tracks.filter((t) => t.readyState === "live").length);
/** ไมค์ถูกระบบตัด */
const kill = (p: Page) => p.evaluate(() => (window as unknown as Snd).__tracks.forEach((t) => t.stop()));
/** ระบบปิดเสียงแทร็กชั่วคราว (แอปอื่นแย่งไมค์) */
const sysMute = (p: Page, on: boolean) => p.evaluate((v) => (window as unknown as Snd).__tracks.forEach((t) => Object.defineProperty(t, "muted", { configurable: true, get: () => v })), on);
const quick = (p: Page) => p.evaluate(() => ((window as unknown as { __micTipMs: number }).__micTipMs = 1500));

test("#mic-quiet-tip: ไมค์ดับ 5 วิ = เตือนบนจอเราเท่านั้น → เปิดไมค์ใหม่ = อีกฝั่งได้ยิน · ไม่ได้สิทธิ์ = บอกไปเปิด · ปิดไมค์เอง = ไม่เตือน · วางตอนขึ้น = ไม่มีไมค์ค้าง", async () => {
  const c = await connect({}, {});
  const tip = c.caller.getByTestId("mic-tip");
  await expect(c.caller.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker");
  await c.caller.waitForTimeout(6000);
  await expect(tip).toHaveCount(0); // ไมค์ปกติ
  // ผู้ใช้ปิดไมค์เอง แล้วระบบปิดเสียงด้วย = ไม่เตือน
  await c.caller.getByTestId("call-mute").click();
  await sysMute(c.caller, true);
  await c.caller.waitForTimeout(6000);
  await expect(tip).toHaveCount(0);
  await c.caller.getByTestId("call-mute").click();
  const t0 = Date.now();
  await expect(tip).toBeVisible({ timeout: 8000 });
  expect(Date.now() - t0).toBeGreaterThan(4000);
  await sysMute(c.caller, false); // ระบบคืนไมค์ = หายเอง
  await expect(tip).toHaveCount(0);
  await kill(c.caller);
  await expect(tip).toBeVisible({ timeout: 8000 });
  await expect(tip).toHaveAttribute("role", "status");
  await expect(c.callee.getByTestId("mic-tip")).toHaveCount(0);
  await c.caller.screenshot({ path: `${MIC}/full-th-384.png` });
  await c.caller.getByTestId("call-minimize").click();
  await expect(tip).toBeVisible();
  await c.caller.screenshot({ path: `${MIC}/mini-th-384.png` });
  await c.caller.getByTestId("call-expand").click();
  // ไม่มีสิทธิ์
  await c.caller.evaluate(() => {
    const md = navigator.mediaDevices as MediaDevices & { __g?: MediaDevices["getUserMedia"] };
    md.__g = md.getUserMedia;
    md.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await c.caller.getByTestId("mic-tip-open").click();
  await expect(tip).toContainText("ตั้งค่าเครื่อง");
  await c.caller.screenshot({ path: `${MIC}/denied-th-384.png` });
  await c.caller.evaluate(() => {
    const md = navigator.mediaDevices as MediaDevices & { __g?: MediaDevices["getUserMedia"] };
    md.getUserMedia = md.__g!;
  });
  await c.caller.getByTestId("mic-tip-open").click();
  await expect(tip).toHaveCount(0);
  await expect.poll(() => myMic(c.caller)).toBe(1);
  await expect.poll(() => c.codes.a).toContain("info:mic_tip_ok");
  expect(c.codes.a.filter((x) => x === "info:mic_tip")).toHaveLength(1); // รหัสเดิมส่งครั้งเดียวต่อหน้า (client-errors)
  // ครั้งที่ 3 ในสายเดียวกัน = ไม่ขึ้นแล้ว · วาง = ไม่มีไมค์ค้าง
  await kill(c.caller);
  await c.caller.waitForTimeout(6500);
  await expect(tip).toHaveCount(0);
  await c.caller.locator(".call-btn.end").click();
  await expect(c.caller.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  expect(await myMic(c.caller)).toBe(0);
  await c.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`#mic-quiet-tip: 320/390/1280 + ตัวอักษรใหญ่ ไม่ล้น ไม่บังปุ่มวางสาย/ลำโพง ทั้งจอเต็มและจอย่อ · ปิดข้อความได้ ${locale}`, async () => {
    const callee = await open("sb", roomPath(data().speakerDm), "android");
    await inRoom(callee.page);
    const x = await open("sa", "/home", "android", locale, 390);
    await x.ctx.addInitScript(rig, {});
    await x.page.goto(`${BASE}${roomPath(data().speakerDm)}`);
    await inRoom(x.page);
    await quick(x.page);
    await x.page.locator(".app-top button.ibtn-accent").first().click();
    await callee.page.locator(".call-overlay .call-btn.ok").click({ timeout: 15_000 });
    await expect(x.page.locator(".call-overlay")).toHaveAttribute("data-phase", "active", { timeout: 20_000 });
    await expect(x.page.getByTestId("call-out")).toHaveAttribute("data-kind", "speaker");
    // ระบบเปิดไมค์คืนเองไม่ได้ (ไม่งั้น fixSound ซ่อมเองตอนย่อจอ แล้วข้อความหายไปก่อนวัด)
    await x.page.evaluate(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("busy", "NotReadableError"))));
    await kill(x.page);
    const tip = x.page.getByTestId("mic-tip");
    await expect(tip).toBeVisible();
    const fits = async (width: number, tag: string, mini: boolean) => {
      await x.page.setViewportSize({ width, height: width > 800 ? 800 : 700 });
      const r = (await tip.boundingBox())!;
      expect(r.x >= 0 && r.x + r.width <= width, `${tag} ${width}`).toBe(true);
      expect(await x.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      for (const sel of mini ? ["[data-testid=call-mini-end]", "[data-testid=mic-tip-open]"] : [".call-actions .call-btn.end", ".call-actions [data-testid=call-speaker]", "[data-testid=mic-tip-open]"]) {
        const ok = await x.page.locator(sel).evaluate((el) => {
          const b = el.getBoundingClientRect();
          return b.height >= 44 && el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
        });
        expect(ok, `${tag} ${width} ${sel}`).toBe(true);
      }
    };
    for (const width of [320, 1280, 390]) await fits(width, "full", false);
    await x.page.evaluate(() => {
      document.querySelector(".call-overlay")!.setAttribute("data-text", "3");
      document.documentElement.style.setProperty("--arena-ts", "1.5");
    });
    for (const width of [320, 390]) await fits(width, "full-xl", false);
    if (locale !== "th") await x.page.screenshot({ path: `${MIC}/full-${locale}-390.png` });
    await x.page.getByTestId("call-minimize").click();
    for (const width of [320, 1280, 390]) await fits(width, "mini", true);
    await x.page.screenshot({ path: `${MIC}/mini-${locale}-390.png` });
    await x.page.getByTestId("mic-tip-close").click();
    await expect(tip).toHaveCount(0);
    await x.page.waitForTimeout(2500);
    await expect(tip).toHaveCount(0);
    await x.page.getByTestId("call-mini-end").click();
    await x.ctx.close();
    await callee.ctx.close();
  });

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`#call-no-sound: บรรทัดทางเสียงออก 320/360 ไม่ล้น ${locale}`, async () => {
    const x = await open("sa", roomPath(data().speakerDm), "android", locale, 360);
    await inRoom(x.page);
    await x.page.locator(".app-top button.ibtn-accent").first().click();
    const line = x.page.getByTestId("call-out");
    await expect(line).toHaveAttribute("data-kind", "speaker");
    await x.page.locator(".call-overlay [data-testid=call-speaker]").click();
    await expect(line).toHaveAttribute("data-kind", "earpiece"); // ข้อความยาวสุด
    await x.page.screenshot({ path: `${SHOTS}/out-${locale}-360.png` });
    for (const width of [320, 360]) {
      await x.page.setViewportSize({ width, height: 640 });
      const r = (await line.boundingBox())!;
      expect(r.x >= 0 && r.x + r.width <= width).toBe(true);
      await barFits(x.page);
    }
    await x.page.locator(".call-btn.end").click();
    await x.ctx.close();
  });
