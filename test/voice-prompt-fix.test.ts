/** #voice-prompt-fix (Kelvin ac5 15 ธ.ค. 20:12 · prod คง Haiku): บังคับ <say> ในโหมดเสียง · ตอบตามภาษาที่ผู้ใช้เลือก · eval ใช้ persona แบบ prod (fixture) */
import { describe, expect, it } from "vitest";
import { buildRequest, DEFAULT_PERSONA, langRules, SAY_REQUIRED, SAY_RULE, systemPrompt, voiceNote } from "../src/server/ai/brain";
import { PROD_PERSONA_FIXTURE } from "../eval/persona";
import scopedWf from "../.github/workflows/ai-eval.yml?raw";
import evalScript from "../scripts/ai-eval.mjs?raw";

describe("#voice-prompt-fix", () => {
  it("โหมดเสียง: ย้ำ <say> เป็นข้อบังคับท้ายสุด · โหมดพูดเต็ม (say=false) ไม่มี", () => {
    expect(voiceNote(true)).toContain(SAY_RULE);
    expect(voiceNote(true)).toContain(SAY_REQUIRED);
    expect(voiceNote(true).indexOf(SAY_REQUIRED)).toBeGreaterThan(voiceNote(true).indexOf(SAY_RULE));
    expect(SAY_REQUIRED).toMatch(/every reply without exception/);
    expect(SAY_REQUIRED).toContain("<neutral><say>");
    expect(voiceNote(true, false)).not.toContain(SAY_REQUIRED);
    expect(voiceNote(false)).toBe("");
    const b = buildRequest({ persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], question: "สวัสดี", userHash: "x", voice: true });
    const last = b.body.messages.at(-1)!;
    expect(String(last.content)).toContain(SAY_REQUIRED);
  });

  it("ภาษา: ตอบตามภาษาที่เลือก · ถอดเสียงเพี้ยนเป็นภาษาอื่น = ถือเป็นภาษาที่เลือก · ลาวเขียนอักษรลาว", () => {
    const lo = langRules("lo").join("\n");
    expect(lo).toContain("Reply in Lao, the language the user chose in the app");
    expect(lo).toMatch(/Lao script/);
    expect(lo).toMatch(/never Thai script/);
    const th = langRules("th").join("\n");
    expect(th).toContain("Reply in Thai");
    expect(th).toMatch(/Vietnamese-, Malay- or Arabic-looking/);
    expect(th).toContain("Mixed Thai/English = reply in Thai");
    expect(langRules("en").join("\n")).not.toMatch(/Thai script|Lao script/);
    // ภาษาที่ไม่รู้จัก = กติกาเดิม
    expect(langRules("xx")).toEqual(["- Reply in the same language as the user's latest message."]);
    // อยู่ใน system ที่ cache (คงที่ต่อภาษา)
    expect(systemPrompt(DEFAULT_PERSONA, "lo")).toContain(langRules("lo")[0]);
    expect(systemPrompt(DEFAULT_PERSONA, "lo")).not.toContain("Reply in the same language as the user's latest message");
  });

  it("eval persona = fixture แบบ prod (KOOL · Kelvin ผู้สร้าง · ครับ) · ไม่อ่าน D1 prod", () => {
    expect(PROD_PERSONA_FIXTURE.name).toBe("KOOL");
    expect(PROD_PERSONA_FIXTURE.facts.join(" ")).toMatch(/Kelvin.*ผู้สร้าง/);
    expect(PROD_PERSONA_FIXTURE.rules.join(" ")).toMatch(/KOOL/);
    expect(PROD_PERSONA_FIXTURE.rules.join(" ")).toMatch(/ครับ/);
    const sys = systemPrompt(PROD_PERSONA_FIXTURE, "th");
    expect(sys).toContain("Extra rules from the admin team:");
    expect(sys).toContain("Confirmed facts (may quote):");
    expect(evalScript).toContain('import("../eval/persona.ts")');
    expect(evalScript).toMatch(/buildRequest\(\{ persona,/);
    expect(scopedWf).not.toMatch(/d1 execute|wrangler d1/);
  });

  it("CI: PR ที่แก้ brain.ts รัน Haiku ก่อนแก้ (brain.ts ของ main) · เพดานรวม ≤ $0.38", () => {
    expect(scopedWf).toContain("git show FETCH_HEAD:src/server/ai/brain.ts > before-brain.ts");
    expect(scopedWf).toContain("EVAL_BRAIN=before-brain.ts EVAL_SET=scoped EVAL_MODEL=claude-haiku-5-5 EVAL_MAX_USD=0.06");
    expect(scopedWf).toMatch(/0\.38-u\("out\/haiku\.json"\)-u\("out\/haiku-before\.json"\)-u\("out\/calls\.json"\)-0\.04/);
    expect(evalScript).toContain("process.env.EVAL_BRAIN");
  });
});
