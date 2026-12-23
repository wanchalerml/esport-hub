/** #esport-install: โหมดปุ่มติดตั้งแอป (Android prompt / iOS / in-app / ติดตั้งแล้ว) + แถบบนปิดได้ 7 วัน */
import { describe, expect, it } from "vitest";
import { BANNER_SNOOZE_MS, installMode, isInAppBrowser, isIos, showBanner } from "../src/lib/install";
import * as TH from "../src/i18n/locales/th";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const LINE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.7.0";
const FB = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 [FBAN/EMA;FBLC/th_TH;FBAV/400.0]";

describe("โหมดติดตั้งแอป", () => {
  it("Android Chrome มี beforeinstallprompt = prompt · ติดตั้งแล้ว/standalone = ซ่อน", () => {
    expect(installMode({ ua: ANDROID, standalone: false, installed: false, hasPrompt: true })).toBe("prompt");
    expect(installMode({ ua: ANDROID, standalone: true, installed: false, hasPrompt: true })).toBe("installed");
    expect(installMode({ ua: ANDROID, standalone: false, installed: true, hasPrompt: false })).toBe("installed");
    expect(installMode({ ua: ANDROID, standalone: false, installed: false, hasPrompt: false })).toBe("manual");
  });
  it("iPhone/iPad Safari = คำแนะนำ iOS · LINE/Facebook in-app = ให้เปิดในเบราว์เซอร์", () => {
    expect(installMode({ ua: IPHONE, standalone: false, installed: false, hasPrompt: false })).toBe("ios");
    expect(isIos(IPAD, 5)).toBe(true);
    expect(isIos(IPAD, 0)).toBe(false); // Mac จริง
    expect(isInAppBrowser(LINE)).toBe(true);
    expect(isInAppBrowser(FB)).toBe(true);
    expect(installMode({ ua: LINE, standalone: false, installed: false, hasPrompt: false })).toBe("inapp");
    expect(installMode({ ua: FB, standalone: false, installed: false, hasPrompt: true })).toBe("inapp");
  });
  it("แถบบน /home: ปิดแล้วซ่อน 7 วัน · ติดตั้งแล้ว/ทำไม่ได้ = ไม่แสดง", () => {
    const now = 1_800_000_000_000;
    expect(showBanner("prompt", null, now)).toBe(true);
    expect(showBanner("prompt", now - 1000, now)).toBe(false);
    expect(showBanner("ios", now - BANNER_SNOOZE_MS, now)).toBe(true);
    expect(showBanner("installed", null, now)).toBe(false);
    expect(showBanner("manual", null, now)).toBe(false);
  });
  it("ข้อความติดตั้งมีครบ 5 ภาษา", () => {
    for (const k of ["installApp", "installBannerText", "installIosStep1", "installIosStep2", "installInApp", "installManual", "installDone", "close"] as const) {
      expect(TH.u[k].length).toBeGreaterThan(1);
    }
  });
});

describe("#esport-screenshare", () => {
  it("แชร์จอได้เฉพาะเบราว์เซอร์ที่มี getDisplayMedia (มือถือส่วนใหญ่ = ซ่อนปุ่ม)", async () => {
    const { canShareScreen } = await import("../src/lib/install");
    const g = globalThis as unknown as { navigator?: unknown };
    const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: { getDisplayMedia: () => 0 } }, configurable: true });
    expect(canShareScreen()).toBe(true);
    Object.defineProperty(globalThis, "navigator", { value: { mediaDevices: {} }, configurable: true });
    expect(canShareScreen()).toBe(false);
    if (saved) Object.defineProperty(globalThis, "navigator", saved);
    void g;
  });
});

describe("#screen-share-desktop-only (Kelvin 8 ธ.ค. เลือก ค)", () => {
  it("คอมพิวเตอร์ที่มี getDisplayMedia = แชร์ได้ · มือถือ/แท็บเล็ต = ไม่ได้เสมอ (แม้มี API)", async () => {
    const { screenShareSupported: ok } = await import("../src/lib/install");
    const desk = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0",
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    ];
    for (const ua of desk) expect(ok({ ua, hasApi: true })).toBe(true);
    expect(ok({ ua: desk[0], hasApi: false })).toBe(false);
    const mobile = [
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36",
      "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ];
    for (const ua of mobile) expect(ok({ ua, hasApi: true })).toBe(false);
    // iPad (iPadOS รายงานเป็น Mac + จอสัมผัส) · userAgentData.mobile
    expect(ok({ ua: desk[3], maxTouchPoints: 5, hasApi: true })).toBe(false);
    expect(ok({ ua: desk[0], uaMobile: true, hasApi: true })).toBe(false);
  });
});

