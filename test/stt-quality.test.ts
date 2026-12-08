/** #esport-voice-ai-quality ขั้น 1: ถอดเสียง turbo + language + vad + กรองข้อความแต่งเอง + ลองซ้ำ + รหัส error */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { cleanWhisper, isPromptEcho, runWhisper, STT_MODEL, sttNeurons, SttError, WHISPER_PROMPT } from "../src/server/translate/stt";

const audio = new Uint8Array([1, 2, 3]).buffer;
const real = { ...env, AI_MOCK: undefined };

describe("ถอดเสียง (ขั้น 1)", () => {
  it("ใช้ turbo · 46.63 neurons/นาที", () => {
    expect(STT_MODEL).toBe("@cf/openai/whisper-large-v3-turbo");
    expect(sttNeurons(60)).toBe(46.63);
  });

  it("ส่ง language ตามภาษาแอป + vad_filter · ไม่รู้ภาษา = ไม่ส่ง", async () => {
    const seen: Record<string, unknown>[] = [];
    const run = async (i: Record<string, unknown>) => (seen.push(i), { text: "สวัสดี" });
    expect(await runWhisper(real, audio, "lo", run)).toBe("สวัสดี");
    await runWhisper(real, audio, "zh-Hans", run);
    await runWhisper(real, audio, null, run);
    expect(seen[0]).toMatchObject({ language: "lo", vad_filter: true, task: "transcribe" });
    expect(typeof seen[0].audio).toBe("string");
    expect(seen[1].language).toBe("zh");
    expect(seen[2].language).toBeUndefined();
  });

  it("คำศัพท์ของแอปเป็น initial_prompt เมื่อรู้ภาษา (เคสจริง: เปิดตัว → ตัวตัว) · พ่นคำช่วยล้วน = ว่าง", async () => {
    const seen: Record<string, unknown>[] = [];
    const run = async (i: Record<string, unknown>) => (seen.push(i), { text: "เปิดตัวที่ไหนครับพี่" });
    expect(await runWhisper(real, audio, "th", run)).toBe("เปิดตัวที่ไหนครับพี่");
    await runWhisper(real, audio, null, run);
    expect(seen[0].initial_prompt).toBe(WHISPER_PROMPT.th);
    expect(String(seen[0].initial_prompt)).toContain("เปิดตัว");
    expect(seen[1].initial_prompt).toBeUndefined();
    for (const l of ["th", "lo", "en", "zh", "ko", "vi"]) expect(WHISPER_PROMPT[l]?.length).toBeGreaterThan(10);
    expect(isPromptEcho("แชท ห้อง กลุ่ม เซิร์ฟเวอร์", "th")).toBe(true);
    expect(isPromptEcho("เปิดตัวที่ไหนครับพี่", "th")).toBe(false);
    expect(isPromptEcho("แชท ห้อง", "th")).toBe(false); // สั้น = อาจเป็นคำพูดจริง
    const echo = async () => ({ text: "Chat, room, group, server, voice message." });
    expect(await runWhisper(real, audio, "en", echo)).toBe("");
  });

  it("กรองเสียงเงียบ/ข้อความแต่งเอง แต่เก็บคำพูดจริง", () => {
    expect(cleanWhisper({ text: "ขอบคุณที่รับชม", transcription_info: { duration_after_vad: 0 } })).toBe("");
    expect(cleanWhisper({ text: " Thank you for watching!" })).toBe("");
    expect(cleanWhisper({ text: "ซับไทยโดย xxx" })).toBe("");
    expect(cleanWhisper({ text: "...", segments: [{ text: "..." }] })).toBe("");
    // segment ที่โมเดลบอกว่าไม่ใช่เสียงพูด / วนซ้ำ = ตัด
    expect(cleanWhisper({ text: "x", segments: [{ text: "ฮัลโหล", no_speech_prob: 0.9, avg_logprob: -1.2 }, { text: "ไปไหนมา", no_speech_prob: 0.01, avg_logprob: -0.2 }] })).toBe("ไปไหนมา");
    expect(cleanWhisper({ text: "x", segments: [{ text: "la la la la la la la", compression_ratio: 3.1 }] })).toBe("");
    // คนพูด "ขอบคุณครับ" ชัด ๆ (มั่นใจสูง) = เก็บไว้
    expect(cleanWhisper({ text: "ขอบคุณครับ", segments: [{ text: "ขอบคุณครับ", no_speech_prob: 0.02, avg_logprob: -0.15 }], transcription_info: { duration_after_vad: 1.4 } })).toBe("ขอบคุณครับ");
    expect(cleanWhisper({ text: "ขอบคุณครับ เดี๋ยวโทรกลับ" })).toBe("ขอบคุณครับ เดี๋ยวโทรกลับ");
  });

  it("error ชั่วคราว = ลองซ้ำ 1 ครั้ง · ยังไม่ได้ = stt_busy · ไฟล์เสีย = stt_bad_audio ทันที · ผลผิดรูป = stt_failed", async () => {
    let n = 0;
    const flaky = async () => {
      if (n++ === 0) throw new Error("3040: Capacity temporarily exceeded (429)");
      return { text: "ok" };
    };
    expect(await runWhisper(real, audio, "th", flaky)).toBe("ok");
    expect(n).toBe(2);
    const busy = async () => {
      throw new Error("503 overloaded");
    };
    await expect(runWhisper(real, audio, "th", busy)).rejects.toMatchObject({ code: "stt_busy" });
    let m = 0;
    const bad = async () => {
      m++;
      throw new Error("Invalid audio: failed to decode");
    };
    await expect(runWhisper(real, audio, "th", bad)).rejects.toMatchObject({ code: "stt_bad_audio" });
    expect(m).toBe(1);
    await expect(runWhisper(real, audio, "th", async () => ({ nope: 1 }))).rejects.toBeInstanceOf(SttError);
    await expect(runWhisper(real, audio, "th", async () => ({ nope: 1 }))).rejects.toMatchObject({ code: "stt_failed" });
  });

  it("ไม่มี AI binding และไม่ใช่ mock = ai_not_configured", async () => {
    await expect(runWhisper({ ...env, AI_MOCK: undefined, AI: undefined }, audio, "th")).rejects.toMatchObject({ code: "ai_not_configured" });
  });
});
