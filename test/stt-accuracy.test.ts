/** #stt-accuracy: โมดูลถอดเสียงกลาง — แบบ legacy/turbo/free · คำใบ้ · เกลาแบบปลอดภัย (ไม่มั่นใจ/เปลี่ยนมาก = คงคำเดิม) */
import { describe, expect, it } from "vitest";
import { acceptRefine, buildPrompt, cleanWhisper, isPromptEcho, refineTranscript, STT_MODEL, STT_MODEL_TURBO, transcribe, type AiRun } from "../src/server/translate/stt";

const audio = new Uint8Array([1, 2, 3]);
function fake(reply: (model: string, input: Record<string, unknown>) => unknown) {
  const calls: { model: string; input: Record<string, unknown> }[] = [];
  const run: AiRun = async (model, input) => (calls.push({ model, input }), reply(model, input));
  return { run, calls };
}

describe("โมดูลถอดเสียงกลาง", () => {
  it("legacy = whisper เดิมไม่บอกภาษา · turbo = turbo + ภาษา + vad (ผู้ช่วย AI เดิม) · free = + คำใบ้ชื่อคนในห้อง", async () => {
    const { run, calls } = fake(() => ({ text: " สวัสดี " }));
    expect((await transcribe(run, audio, 6, { variant: "legacy", lang: "th" })).text).toBe("สวัสดี");
    await transcribe(run, audio, 6, { variant: "turbo", lang: "lo" });
    await transcribe(run, audio, 6, { variant: "free", lang: "th", hints: { names: ["แพรวา", "แพรวา", " "], recent: ["a", "b", "c", "ล่าสุด"] } });
    expect(calls[0].model).toBe(STT_MODEL);
    expect(calls[0].input.language).toBeUndefined();
    expect(calls[1]).toMatchObject({ model: STT_MODEL_TURBO, input: { language: "lo", vad_filter: true } });
    expect(calls[1].input.initial_prompt).toBeUndefined();
    const p = String(calls[2].input.initial_prompt);
    expect(p).toContain("AaiixZ Arena");
    expect(p.match(/แพรวา/g)).toHaveLength(1);
    expect(p).toContain("ล่าสุด");
    expect(p).not.toContain(". a"); // ข้อความล่าสุด ≤ 3
    expect(calls[2].input.condition_on_previous_text).toBe(false);
  });

  it("ไม่รู้ภาษา = ไม่มีคำใบ้ · คำใบ้ยาวเกิน = เก็บท้าย ≤ 400 ตัว", () => {
    expect(buildPrompt(undefined, { names: ["x"] })).toBeUndefined();
    expect(buildPrompt("th", { recent: ["ก".repeat(900)] })!.length).toBe(400);
  });

  it("free กรองเสียงเงียบ/วลีแต่งเอง/พ่นคำใบ้", async () => {
    expect(cleanWhisper({ text: "ขอบคุณที่รับชม", transcription_info: { duration_after_vad: 0 } })).toBe("");
    expect(cleanWhisper({ text: "Thank you for watching!" })).toBe("");
    const prompt = buildPrompt("th", { names: ["แพรวา"] });
    expect(isPromptEcho("แชท ห้อง กลุ่ม แพรวา", prompt)).toBe(true);
    expect(isPromptEcho("แชท ห้อง", prompt)).toBe(false);
    const { run } = fake(() => ({ text: "แชท ห้อง กลุ่ม เซิร์ฟเวอร์" }));
    expect((await transcribe(run, audio, 3, { lang: "th" })).text).toBe("");
  });

  it("เกลา: รับเฉพาะเมื่อมั่นใจ + เปลี่ยนน้อย + ภาษาเดิม · เก็บคำดิบคู่", async () => {
    expect(acceptRefine("ไปเที่ยวกับแพวา", "ไปเที่ยวกับแพรวา", "th", true)).toBeNull();
    expect(acceptRefine("ไปเที่ยวกับแพวา", "ไปเที่ยวกับแพรวา", "th", false)).toBe("not_sure");
    expect(acceptRefine("ไปเที่ยวกับแพวา", "go travel with Praewa", "th", true)).not.toBeNull(); // แปล = ไม่รับ
    expect(acceptRefine("ไปเที่ยวกับแพวา", "ไปเที่ยวกับแพรวาและเพื่อนอีกสามคนตอนเย็น", "th", true)).toBe("length"); // เติมคำ = ไม่รับ
    expect(acceptRefine("ไปเที่ยว", "ไปเที่ยว", "th", true)).toBe("same");
    const ok = fake((m) => (m === STT_MODEL_TURBO ? { text: "ไปเที่ยวกับแพวา" } : { response: '<think>x</think>{"text":"ไปเที่ยวกับแพรวา","sure":true}', usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
    const r = await transcribe(ok.run, audio, 60, { lang: "th", refine: true, hints: { names: ["แพรวา"] } });
    expect(r).toMatchObject({ text: "ไปเที่ยวกับแพรวา", raw: "ไปเที่ยวกับแพวา", refined: true, refineNote: "accepted" });
    expect(r.neurons).toBeGreaterThan(46);
    const unsure = fake((m) => (m === STT_MODEL_TURBO ? { text: "ไปเที่ยวกับแพวา" } : { response: '{"text":"ไปเที่ยวกับแพรวา","sure":false}' }));
    expect(await transcribe(unsure.run, audio, 5, { lang: "th", refine: true })).toMatchObject({ text: "ไปเที่ยวกับแพวา", refined: false, refineNote: "not_sure" });
  });

  it("ตัวเกลาล้ม/ตอบผิดรูป = คงคำเดิม ไม่ทำให้การถอดล้ม", async () => {
    const boom: AiRun = async () => {
      throw new Error("503");
    };
    expect(await refineTranscript(boom, "ทดสอบ", "th")).toMatchObject({ text: null, note: expect.stringMatching(/^error:/) });
    const junk: AiRun = async () => ({ response: "ไม่ใช่ JSON" });
    expect(await refineTranscript(junk, "ทดสอบ", "th")).toMatchObject({ text: null, note: "bad_output" });
  });
});
