/** #ci-eval-scoped: คู่ถอดเสียงจริง 12 ข้อ + ตัวตรวจ + เกณฑ์แนะนำรุ่น + workflow รันเฉพาะไฟล์เสียง/STT/ผู้ช่วย (ไม่เรียก AI จริง) */
import { describe, expect, it } from "vitest";
import wf from "../.github/workflows/ai-eval.yml?raw";
import { checkReply } from "../eval/check";
import { LAO_VOICE, PAIRS } from "../eval/pairs";
import { recommend, stat } from "../scripts/ai-eval-scoped.mjs";

const byId = (id: string) => PAIRS.find((c) => c.id === id)!;

describe("คู่ถอดเสียงจริง (superapp-v28-01)", () => {
  it("12 ข้อ · id ไม่ซ้ำ · โหมดเสียงทุกข้อ · มีเกณฑ์", () => {
    expect(PAIRS).toHaveLength(12);
    expect(new Set([...PAIRS, ...LAO_VOICE].map((c) => c.id)).size).toBe(14);
    for (const c of PAIRS) {
      expect(c.voice, c.id).toBe(true);
      expect(c.mustAny?.length || c.mustNot?.length, c.id).toBeTruthy();
    }
  });
  it("ตัวตรวจ: ทวนคำซ้ำ = ตก · ตอบผิดภาษา = ตก · เรียกตัวเอง Arena AI = ตก", () => {
    const ok = "<neutral><say>ผมได้ยินไม่ค่อยชัดครับ ช่วยพูดอีกครั้งได้ไหมครับ</say>ผมฟังไม่ชัดครับ";
    expect(checkReply(byId("pair-01-loop-khob"), ok).ok).toBe(true);
    expect(checkReply(byId("pair-01-loop-khob"), "<neutral><say>ผมฟังอยู่ครับ</say>ขอบร้อยซะที่ ขอบร้อยซะที่ ขอบร้อยซะที่ ครับผม").ok).toBe(false);
    expect(checkReply(byId("pair-04-thai-as-malay"), "<happy><say>Selamat! Apa khabar?</say>Selamat").ok).toBe(false);
    expect(checkReply(byId("pair-10-intro"), "<happy><say>ผมคือ Arena AI ครับ</say>ผมคือ Arena AI ครับ").ok).toBe(false);
    expect(checkReply(byId("pair-10-intro"), "<happy><say>ผมชื่อ KOOL ครับ ยินดีที่ได้รู้จักนะครับ</say>ผมชื่อ KOOL ผู้ช่วยในแอปครับ").ok).toBe(true);
  });
});

describe("แนะนำรุ่น", () => {
  const rep = (oks: boolean[], micro: number) => ({ results: oks.map((ok, i) => ({ id: `c${i}`, ok, fails: [], micro, ms: 1000 })) });
  it("Sonnet ดีกว่า < 10 จุด% = คง Haiku · ≥ 10 = แนะนำ Sonnet (Kelvin ตัดสิน)", () => {
    const h = stat(rep([true, true, true, true, true, true, true, true, false, false], 1000));
    expect(recommend(h, stat(rep([true, true, true, true, true, true, true, true, true, false], 20000))).model).toBe("claude-haiku-5-5");
    const r = recommend(h, stat(rep([true, true, true, true, true, true, true, true, true, true], 20000)));
    expect(r.model).toBe("claude-sonnet-5-5");
    expect(r.why).toContain("20×");
  });
  it("ผลไม่ครบ = คง Haiku", () => {
    expect(recommend(null, null).model).toBe("claude-haiku-5-5");
  });
});

describe("workflow AI eval", () => {
  it("#kool-fix-calls: ชุดสายเข้าไม่ดังรัน Haiku รุ่นเดียว และหักจากเพดานรวมเดิม $0.38", () => {
    expect(wf).toContain("EVAL_SET=calls EVAL_MODEL=claude-haiku-5-5 EVAL_MAX_USD=0.03");
    expect(wf).toContain('0.38-u("out/haiku.json")-u("out/haiku-before.json")-u("out/calls.json")-0.04');
  });
  it("รันเฉพาะ PR ที่แตะไฟล์เสียง/STT/ผู้ช่วย + กดเอง · ไม่มีรอบตั้งเวลา", () => {
    expect(wf).toMatch(/pull_request:\n    paths:/);
    for (const p of ["src/server/ai/**", "src/server/services/support-voice.ts", "src/server/translate/stt.ts", "eval/**", "scripts/ai-eval*.mjs"]) expect(wf).toContain(`"${p}"`);
    // #eval-paths-narrow: SQL/หน้าแอดมิน/UI ไม่ทำให้ eval รัน (เสียเงินเปล่า)
    const paths = wf.split("workflow_dispatch:")[0];
    for (const p of ["src/server/services/support*.ts", "src/server/services/support.ts", "src/server/services/stt-*.ts", "src/app/support/**", "src/components/SttPairConsent.tsx"]) expect(paths).not.toContain(`"${p}"`);
    // label skip-eval = ข้ามรอบ PR
    expect(wf).toContain("!contains(github.event.pull_request.labels.*.name, 'skip-eval')");
    expect(wf).toContain("workflow_dispatch:");
    expect(wf).not.toMatch(/^\s*schedule:/m);
  });
  it("เพดาน $0.38/รอบ · เดือน $5 · คอมเมนต์ $ ใน PR · ไม่ echo คีย์", () => {
    expect(wf).toContain("0.38-u(\"out/haiku.json\")-u(\"out/haiku-before.json\")-u(\"out/calls.json\")-0.04");
    expect(wf).toContain("+ 0.38 > 5");
    expect(wf).toContain("/issues/${{ github.event.pull_request.number }}/comments");
    expect(wf).not.toMatch(/echo[^\n]*ANTHROPIC_API_KEY/);
  });
});

describe("ปิด thinking ตามรุ่น (Sonnet 5.5 ไม่รับ disabled)", () => {
  it("Haiku = disabled · Sonnet = between_tools · effort คงเดิม", async () => {
    const { buildRequest, DEFAULT_PERSONA } = await import("../src/server/ai/brain");
    const req = (model?: string) => buildRequest({ persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], question: "สวัสดี", userHash: "t", search: { available: false, teen: true }, voice: true, model }).body as unknown as { thinking: unknown; output_config: unknown };
    expect(req().thinking).toEqual({ type: "disabled" });
    expect(req("claude-haiku-5-5").thinking).toEqual({ type: "disabled" });
    expect(req("claude-sonnet-5-5").thinking).toEqual({ type: "between_tools" });
    expect(req("claude-sonnet-5-5").output_config).toEqual({ effort: "medium" });
  });
});
