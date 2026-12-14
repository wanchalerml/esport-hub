/** #call-data-saver: เลือกโปรไฟล์ตามเครือข่าย · เพดานภาพ/แชร์จอ · หยุดส่งภาพตอนพื้นหลัง · MB/นาที · ลดค่า relay */
import { describe, expect, it } from "vitest";
import { kbpsToMbMin, mbPerMin, relaySavingMbMin, saverLevel, scaleFor, SCREEN_CAPS, videoActive, videoCaps } from "../src/lib/call-quality-core";

describe("เลือกโปรไฟล์ตามเครือข่าย", () => {
  it("auto: Wi-Fi/4g = ปกติ", () => {
    expect(saverLevel("auto", { type: "wifi", effectiveType: "4g" })).toBe("off");
    expect(saverLevel("auto", { effectiveType: "4g" })).toBe("off");
    expect(saverLevel("auto", {})).toBe("off");
  });
  it("auto: ไม่รู้เครือข่าย (Safari/Firefox ไม่มี navigator.connection) = ปกติ", () => {
    expect(saverLevel("auto", null)).toBe("off");
    expect(saverLevel("auto", undefined)).toBe("off");
  });
  it("auto: เน็ตมือถือ / Save-Data / effectiveType ไม่ใช่ 4g = ประหยัด", () => {
    expect(saverLevel("auto", { type: "cellular", effectiveType: "4g" })).toBe("saver");
    expect(saverLevel("auto", { saveData: true, effectiveType: "4g" })).toBe("saver");
    expect(saverLevel("auto", { type: "wifi", effectiveType: "3g" })).toBe("saver3g");
    expect(saverLevel("auto", { effectiveType: "2g" })).toBe("saver3g");
    expect(saverLevel("auto", { effectiveType: "slow-2g" })).toBe("saver3g");
  });
  it("ผู้ใช้สั่งเอง: on = ประหยัดเสมอ (3g = ประหยัดมาก) · off = ปกติแม้เน็ตมือถือ", () => {
    expect(saverLevel("on", { type: "wifi", effectiveType: "4g" })).toBe("saver");
    expect(saverLevel("on", null)).toBe("saver");
    expect(saverLevel("on", { effectiveType: "3g" })).toBe("saver3g");
    expect(saverLevel("off", { type: "cellular", saveData: true, effectiveType: "2g" })).toBe("off");
  });
});

describe("เพดานภาพ", () => {
  it("ประหยัด 360p 15fps 250k · 3g 270p 15fps 150k (ผ่าน relay ก็เท่ากัน)", () => {
    for (const relay of [false, true]) {
      expect(videoCaps({ relay, saver: "saver" })).toEqual({ width: 640, height: 360, frameRate: 15, maxBitrate: 250_000 });
      expect(videoCaps({ relay, saver: "saver3g" })).toEqual({ width: 480, height: 270, frameRate: 15, maxBitrate: 150_000 });
    }
  });
  it("ปกติ (Wi-Fi) มีเพดาน 720p 24fps ≤ 800k · relay ยัง 360p (ง3)", () => {
    expect(videoCaps({ relay: false, saver: "off" })).toEqual({ width: 1280, height: 720, frameRate: 24, maxBitrate: 800_000 });
    expect(videoCaps({ relay: true, saver: "off" }).height).toBe(360);
  });
  it("แชร์จอ 5fps ~300k", () => expect(SCREEN_CAPS).toEqual({ frameRate: 5, maxBitrate: 300_000 }));
  it("ย่อภาพด้วย scaleResolutionDownBy เมื่อกล้องใหญ่กว่าเพดาน", () => {
    expect(scaleFor(720, 360)).toBe(2);
    expect(scaleFor(720, 270)).toBe(2.67);
    expect(scaleFor(360, 360)).toBe(1);
    expect(scaleFor(240, 360)).toBe(1);
    expect(scaleFor(undefined, 360)).toBe(1);
  });
});

describe("พื้นหลัง/จอดับ", () => {
  it("กล้อง: พื้นหลัง = หยุดส่งภาพ · กลับมา = ส่งต่อ", () => {
    expect(videoActive({ paused: false, hidden: true, screen: false })).toBe(false);
    expect(videoActive({ paused: false, hidden: false, screen: false })).toBe(true);
  });
  it("แชร์จอยังส่งตอนแท็บพื้นหลัง (ผู้ใช้สลับไปหน้าที่แชร์) · เน็ตแย่มาก = หยุดทุกแบบ", () => {
    expect(videoActive({ paused: false, hidden: true, screen: true })).toBe(true);
    expect(videoActive({ paused: true, hidden: false, screen: true })).toBe(false);
  });
});

describe("ตัวนับ MB/นาที + relay", () => {
  it("MB/นาที จากไบต์ทั้งสาย · < 10 วิ = ยังไม่โชว์", () => {
    expect(mbPerMin(7_100_000, 8 * 60_000)).toBe(0.9);
    expect(mbPerMin(1_000_000, 5_000)).toBeNull();
    expect(mbPerMin(0, 60_000)).toBeNull();
  });
  it("kbps → MB/นาที", () => {
    expect(kbpsToMbMin(1000)).toBe(7.5);
    expect(kbpsToMbMin(250)).toBe(1.9);
  });
  it("ผ่าน relay: วิดีโอประหยัดลด ~1.9 MB/นาที ต่อทิศทาง (3g ~2.7) · เสียงล้วน ~0.1 · ปกติ = 0", () => {
    expect(relaySavingMbMin("saver", true)).toBe(1.9);
    expect(relaySavingMbMin("saver3g", true)).toBe(2.7);
    expect(relaySavingMbMin("saver", false)).toBe(0.1);
    expect(relaySavingMbMin("off", true)).toBe(0);
  });
});
