/** #chat-pr-sweep (จาก PR #71 ai-chat-quality): กรองข้อความที่ whisper แต่งเองตอนเงียบ + ลองซ้ำ 1 ครั้งเมื่อ error ชั่วคราว */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/server/env";
import { cleanWhisper, isBusyAiError, runWhisper, STT_MODEL, STT_MODEL_TURBO } from "../src/server/translate/stt";

const audio = new Uint8Array([1, 2, 3]).buffer;
/** env จริง (ไม่ใช่ mock) + AI ปลอมที่จดว่าเรียกโมเดลไหน */
function fakeAi(turbo: (n: number) => unknown, base: unknown = { text: "base" }) {
  const calls: string[] = [];
  let n = 0;
  const AI = {
    run: async (m: string) => {
      calls.push(m);
      if (m === STT_MODEL_TURBO) {
        const r = turbo(n++);
        if (r instanceof Error) throw r;
        return r;
      }
      return base;
    },
  };
  return { e: { ...env, AI_MOCK: undefined, AI } as unknown as Env, calls };
}

describe("cleanWhisper", () => {
  it("ตัดวลีแต่งเอง/เสียงเงียบ แต่เก็บคำพูดจริง", () => {
    expect(cleanWhisper({ text: "ขอบคุณที่รับชม", transcription_info: { duration_after_vad: 0 } })).toBe("");
    expect(cleanWhisper({ text: " Thank you for watching!" })).toBe("");
    expect(cleanWhisper({ text: "ซับไทยโดย xxx" })).toBe("");
    expect(cleanWhisper({ text: "...", segments: [{ text: "..." }] })).toBe("");
    expect(cleanWhisper({ text: "x", segments: [{ text: "ฮัลโหล", no_speech_prob: 0.9, avg_logprob: -1.2 }, { text: "ไปไหนมา", no_speech_prob: 0.01, avg_logprob: -0.2 }] })).toBe("ไปไหนมา");
    expect(cleanWhisper({ text: "x", segments: [{ text: "la la la la la la la", compression_ratio: 3.1 }] })).toBe("");
    // พูด "ขอบคุณครับ" ชัด ๆ (มั่นใจสูง) = เก็บ · ประโยคยาวที่ขึ้นต้นด้วยขอบคุณ = เก็บ
    expect(cleanWhisper({ text: "ขอบคุณครับ", segments: [{ text: "ขอบคุณครับ", no_speech_prob: 0.02, avg_logprob: -0.15 }], transcription_info: { duration_after_vad: 1.4 } })).toBe("ขอบคุณครับ");
    expect(cleanWhisper({ text: "ขอบคุณครับ เดี๋ยวโทรกลับ" })).toBe("ขอบคุณครับ เดี๋ยวโทรกลับ");
  });
  it("แยก error ชั่วคราว", () => {
    expect(isBusyAiError(new Error("3040: Capacity temporarily exceeded (429)"))).toBe(true);
    expect(isBusyAiError(new Error("503 overloaded"))).toBe(true);
    expect(isBusyAiError(new Error("Invalid audio: failed to decode"))).toBe(false);
  });
});

describe("runWhisper (turbo + ภาษา)", () => {
  it("ผลผ่าน cleanWhisper · เงียบ = ว่าง (ไม่ตกไปโมเดลเดิม)", async () => {
    const { e, calls } = fakeAi(() => ({ text: "ขอบคุณที่รับชม", transcription_info: { duration_after_vad: 0 } }));
    expect(await runWhisper(e, audio, { lang: "th" })).toBe("");
    expect(calls).toEqual([STT_MODEL_TURBO]);
  });
  it("error ชั่วคราว = ลองซ้ำ 1 ครั้ง", async () => {
    const { e, calls } = fakeAi((n) => (n === 0 ? new Error("503 overloaded") : { text: "ไปไหนมา" }));
    expect(await runWhisper(e, audio, { lang: "th" })).toBe("ไปไหนมา");
    expect(calls).toEqual([STT_MODEL_TURBO, STT_MODEL_TURBO]);
  });
  it("ไฟล์เสีย = ไม่ลองซ้ำ ตกไปโมเดลเดิมทันที · ล้มสองครั้ง = ตกไปโมเดลเดิม", async () => {
    const bad = fakeAi(() => new Error("Invalid audio: failed to decode"));
    expect(await runWhisper(bad.e, audio, { lang: "th" })).toBe("base");
    expect(bad.calls).toEqual([STT_MODEL_TURBO, STT_MODEL]);
    const busy = fakeAi(() => new Error("429 rate limit"));
    expect(await runWhisper(busy.e, audio, { lang: "th" })).toBe("base");
    expect(busy.calls).toEqual([STT_MODEL_TURBO, STT_MODEL_TURBO, STT_MODEL]);
  });
  it("ไม่รู้ภาษา = โมเดลเดิมตรง ๆ (พฤติกรรมเดิม)", async () => {
    const { e, calls } = fakeAi(() => ({ text: "x" }));
    expect(await runWhisper(e, audio, {})).toBe("base");
    expect(calls).toEqual([STT_MODEL]);
  });
});
