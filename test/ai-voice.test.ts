/** #esport-ai-voice: ถอดเสียง (ไม่เก็บไฟล์ · ต้องรับทราบก่อน · โควตาเดิม) · เสียงตอบฟรี (Workers AI en/zh/ko · ไทย/ลาว = เบราว์เซอร์ · ≥80% = เบราว์เซอร์) */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import * as V from "../src/server/services/support-voice";
import { utcDay } from "../src/server/usage";
import { mkUser } from "./helpers";

const mEnv = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
// webm ขั้นต่ำ (EBML header) ให้ตัวตรวจชนิดเสียงผ่าน
const webm = () => {
  const b = new Uint8Array(200);
  b.set([0x1a, 0x45, 0xdf, 0xa3]);
  b.set(new TextEncoder().encode("..webm..A_OPUS.."), 4);
  return b.buffer;
};

describe("ถอดเสียงในแชทแอดมิน AI", () => {
  it("ต้องรับทราบการแจ้งก่อน", async () => {
    const id = await mkUser();
    await expect(V.transcribeSupport(makeCtx(mEnv, id), webm(), 2000)).rejects.toThrow("notice_required");
  });
  it("ถอดได้ + นับนาทีต่อคน (รวมกับถอดเสียงแชท) · เกิน 10 นาที/วัน = หยุด", async () => {
    const id = await mkUser();
    await S.ackNotice(makeCtx(mEnv, id));
    const r = await V.transcribeSupport(makeCtx(mEnv, id), webm(), 2400);
    expect(r).toEqual({ text: "สวัสดีครับ", seconds: 3 });
    await env.DB.prepare("UPDATE stt_user_daily SET seconds = 599 WHERE user_id = ?").bind(id).run();
    await expect(V.transcribeSupport(makeCtx(mEnv, id), webm(), 2000)).rejects.toThrow("transcribe_user_limit");
  });
  it("ไม่ใช่ไฟล์เสียง = ปฏิเสธ", async () => {
    const id = await mkUser();
    await S.ackNotice(makeCtx(mEnv, id));
    await expect(V.transcribeSupport(makeCtx(mEnv, id), new Uint8Array(100).buffer, 2000)).rejects.toThrow("unsupported_file");
  });
});

describe("เสียงตอบ (ฟรีเท่านั้น)", () => {
  it("ไทย/ลาว = เบราว์เซอร์พูด (null) · en/zh/ko = Workers AI MeloTTS", async () => {
    const id = await mkUser();
    for (const lang of ["th", "lo"]) expect(await V.ttsSupport(makeCtx(mEnv, id), { text: "สวัสดี", lang })).toBeNull();
    for (const lang of ["en", "zh-Hans", "ko"]) expect((await V.ttsSupport(makeCtx(mEnv, id), { text: "Hello there", lang }))?.audio.byteLength).toBeGreaterThan(44);
    expect(V.MELO_LANG).toEqual({ en: "en", "zh-Hans": "zh", ko: "kr" });
  });
  it("ใช้โควตา Workers AI วันนี้ ≥ 80% → ไม่ใช้ Workers AI (เบราว์เซอร์พูดแทน)", async () => {
    const id = await mkUser();
    const day = utcDay(Date.now());
    const cur = (await env.DB.prepare("SELECT neurons FROM ai_usage_daily WHERE day = ?").bind(day).first<{ neurons: number }>())?.neurons ?? 0;
    await env.DB.prepare("INSERT INTO ai_usage_daily (day, neurons, requests) VALUES (?, 8000, 0) ON CONFLICT (day) DO UPDATE SET neurons = 8000").bind(day).run();
    expect(await V.ttsSupport(makeCtx(mEnv, id), { text: "Hello", lang: "en" })).toBeNull();
    expect((await V.voiceStatus(makeCtx(mEnv, id), "en")).tts).toBe("browser");
    await env.DB.prepare("UPDATE ai_usage_daily SET neurons = ? WHERE day = ?").bind(cur, day).run();
  });
  it("ข้อความที่พูด: ตัดลิงก์/แหล่งที่มา/อีโมจิ", () => {
    expect(V.speakable("ไปที่ /settings/profile ได้เลย 👍\n🔗 TMD — https://tmd.go.th/")).toBe("ไปที่ ได้เลย");
  });
});

describe("#ai-composer-same: ไฟล์เสียงจากแผ่น + ของห้องผู้ช่วย", () => {
  const mp3 = (id3: boolean) => {
    const b = new Uint8Array(400);
    let o = 0;
    if (id3) {
      b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 20]);
      o = 30;
    }
    b.set([0xff, 0xfb, 0x90, 0x64], o); // MPEG-1 layer III 128 kbps 44.1 kHz
    return b;
  };
  it("รับ mp3 (มี/ไม่มี ID3) + ชนิดเดิมของไมค์ · ไม่ใช่เสียง = null", () => {
    expect(V.speechFile(mp3(false))).toBe("mp3");
    expect(V.speechFile(mp3(true))).toBe("mp3");
    expect(V.speechFile(new Uint8Array(webm()))).toBe("webm");
    const junk = new Uint8Array(400).fill(0x41);
    expect(V.speechFile(junk)).toBeNull();
    const badRate = mp3(false);
    badRate[2] = 0xf0; // bitrate สงวน
    expect(V.speechFile(badRate)).toBeNull();
  });
  it("ถอด mp3 ได้ผ่าน transcribeSupport", async () => {
    const id = await mkUser();
    await S.ackNotice(makeCtx(mEnv, id));
    const r = await V.transcribeSupport(makeCtx(mEnv, id), mp3(true).buffer, 4000, "th");
    expect(r).toEqual({ text: "สวัสดีครับ", seconds: 4 });
  });
});
