/** #esport-call-quality: Opus FEC/DTX/บิตเรต · เพดานภาพตามเส้นทาง (ง3 ไม่ลด) · ตัวบอกสัญญาณ · ภาพปิด/เปิดคืนตามเน็ต */
import { describe, expect, it } from "vitest";
import { createVideoGuard, rate, tuneOpus, videoCaps } from "../src/lib/call-quality-core";
import { callConfig } from "../src/server/calls/config";
import type { Env } from "../src/server/env";

const SDP = [
  "v=0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111 63",
  "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1",
  "a=rtpmap:63 red/48000/2",
  "m=video 9 UDP/TLS/RTP/SAVPF 96",
  "a=rtpmap:96 VP8/90000",
  "",
].join("\r\n");

describe("Opus", () => {
  it("เปิด FEC + DTX + บิตเรตเสียงพูด mono · คงค่าเดิมอื่น", () => {
    const out = tuneOpus(SDP, 32);
    const line = out.split("\r\n").find((l) => l.startsWith("a=fmtp:111"))!;
    expect(line).toContain("minptime=10");
    expect(line).toContain("useinbandfec=1");
    expect(line).toContain("usedtx=1");
    expect(line).toContain("maxaveragebitrate=32000");
    expect(line).toContain("stereo=0");
    // ไม่แตะ video / red
    expect(out).toContain("a=rtpmap:96 VP8/90000");
    expect(out).toContain("a=rtpmap:63 red/48000/2");
  });
  it("ไม่มี fmtp = เพิ่มให้ · ประหยัดเน็ต 24 kbps", () => {
    const out = tuneOpus(SDP.replace("a=fmtp:111 minptime=10;useinbandfec=1\r\n", ""), 24);
    expect(out).toMatch(/a=fmtp:111 [^\r\n]*maxaveragebitrate=24000/);
  });
  it("ไม่มี opus = คืนเดิม", () => expect(tuneOpus("v=0\r\n")).toBe("v=0\r\n"));
});

describe("เพดานภาพ (ง3)", () => {
  it("P2P ≤ 720p 24fps 800k (#call-data-saver) · TURN 360p/500k · ประหยัดเน็ต 360p 15fps 250k", () => {
    expect(videoCaps({ relay: false, saver: false })).toMatchObject({ height: 720, frameRate: 24, maxBitrate: 800_000 });
    expect(videoCaps({ relay: true, saver: false })).toMatchObject({ height: 360, maxBitrate: 500_000 });
    expect(videoCaps({ relay: false, saver: true })).toMatchObject({ height: 360, frameRate: 15, maxBitrate: 250_000 });
    // VP9/AV1: บิตน้อยลงที่คุณภาพเท่ากัน
    expect(videoCaps({ relay: true, saver: false, codec: "video/VP9" })).toMatchObject({ height: 360, maxBitrate: 300_000 });
    expect(videoCaps({ relay: false, saver: false, codec: "video/AV1" })).toMatchObject({ height: 720, maxBitrate: 600_000 });
  });
  it("กลุ่ม SFU ยังเป็น 360p ≤ 8 จอ (พรีเมียมปิด)", () => {
    const c = callConfig({} as Env);
    expect(c.premium).toBe(false);
    expect(c.camera.height).toBe(360);
    expect(c.maxVideoTiles).toBe(8);
  });
});

describe("สัญญาณ", () => {
  it("ดี/พอใช้/อ่อน", () => {
    expect(rate(60, 0, 2000)).toBe("good");
    expect(rate(350, 1, 2000)).toBe("fair");
    expect(rate(80, 5, 2000)).toBe("fair");
    expect(rate(80, 12, 2000)).toBe("weak");
    expect(rate(80, 0, 50)).toBe("weak");
  });
  it("เน็ตแย่ต่อเนื่อง ~6 วิ = ปิดภาพ · ดีขึ้น ~10 วิ = เปิดคืนเอง · แย่ครั้งเดียวไม่ปิด", () => {
    const g = createVideoGuard();
    expect(g("weak")).toBe(false);
    expect(g("good")).toBe(false);
    expect([g("weak"), g("weak"), g("weak")]).toEqual([false, false, true]);
    expect([g("fair"), g("good"), g("good"), g("good")]).toEqual([true, true, true, true]);
    expect(g("good")).toBe(false);
  });
});
