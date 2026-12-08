/** #ai-chat-quality (Kelvin 8 ธ.ค. 22:58): ข้อความจากไมค์อาจถอดผิด → AI เดาคำที่ใกล้เสียงที่สุด · ตอบภาษาแอป · สำนวนเป็นกันเอง · STT ได้ภาษาแอปเป็น hint */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { buildRequest, DEFAULT_PERSONA, systemPrompt } from "../src/server/ai/brain";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import { runWhisper } from "../src/server/translate/stt";
import { mkUser } from "./helpers";

const mEnv = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const base = { persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], userHash: "u" };
const userText = (body: { messages: { role: string; content: unknown }[] }) => body.messages.filter((m) => m.role === "user").at(-1)!.content as string;

describe("คำสั่งระบบ: ข้อความจากเสียง", () => {
  const sp = systemPrompt(DEFAULT_PERSONA, "th");
  it("บอกว่าเสียงอาจถอดผิด → เดาคำที่ใกล้เสียงที่สุดแล้วตอบเลย (เคส ภาษาท้าย → ภาษาไทย)", () => {
    expect(sp).toContain('source="voice"');
    expect(sp).toMatch(/misheard/);
    expect(sp).toContain('"ภาษาท้าย" = "ภาษาไทย"');
    expect(sp).toMatch(/Never quote, correct or comment on the transcription/);
  });
  it("ตอบภาษาแอป · ไม่เดาภาษาจากเสียงเพี้ยน · ไม่ขอให้พิมพ์ภาษาอื่น", () => {
    expect(sp).toMatch(/reply in Thai \(the user's app language\)/);
    expect(sp).toMatch(/never decide the user's language from a voice message/);
    expect(sp).toMatch(/never ask them to type or switch language/);
    expect(systemPrompt(DEFAULT_PERSONA, "lo")).toMatch(/reply in Lao \(the user's app language\)/);
  });
  it("สำนวนเป็นกันเอง สั้น ไม่แข็ง", () => {
    expect(sp).toMatch(/warm, easygoing friend/);
    expect(sp).toMatch(/voice: 1–2 short sentences/);
  });
  it("ถามกลับ (<confused>) เฉพาะเมื่อเดาไม่ได้จริง", () => {
    expect(sp).toMatch(/<confused> \(you really cannot tell what they mean even after guessing/);
  });
});

describe("คำขอ AI: ติดธงเสียง", () => {
  it("voice = <user_message source=\"voice\"> · พิมพ์ = เหมือนเดิม", () => {
    const v = buildRequest({ ...base, question: "ผมพูดภาษาท้าย คุณสบายดีไหม", voice: true }).body;
    expect(userText(v)).toBe('<user_message source="voice">\nผมพูดภาษาท้าย คุณสบายดีไหม\n</user_message>');
    const typed = buildRequest({ ...base, question: "สวัสดี" }).body;
    expect(userText(typed)).toBe("<user_message>\nสวัสดี\n</user_message>");
  });
  it("system ยัง cache ได้ (ธงอยู่ในข้อความ ไม่อยู่ใน system)", () => {
    const a = buildRequest({ ...base, question: "a", voice: true }).body.system;
    const b = buildRequest({ ...base, question: "a" }).body.system;
    expect(a).toEqual(b);
  });
});

describe("askSupport: จำว่าข้อความมาจากเสียง", () => {
  const ask = async (uid: string, input: Parameters<typeof S.askSupport>[1]) => {
    await S.askSupport(makeCtx(mEnv, uid), input, () => {});
  };
  it("voice:true → source 'voice' · พิมพ์ → null · ตอบปกติ", async () => {
    const uid = await mkUser();
    await S.ackNotice(makeCtx(mEnv, uid));
    await ask(uid, { text: "สวัสดี", lang: "th", voice: true });
    await ask(uid, { text: "ขอบคุณ", lang: "th" });
    const rows = (await env.DB.prepare("SELECT m.role, m.content, m.source FROM support_messages m JOIN support_threads t ON t.id = m.thread_id WHERE t.user_id = ? ORDER BY m.created_at, m.rowid").bind(uid).all<{ role: string; content: string; source: string | null }>()).results;
    const users = rows.filter((r) => r.role === "user");
    expect(users.map((r) => r.source)).toEqual(["voice", null]);
    expect(rows.filter((r) => r.role === "ai")).toHaveLength(2);
  });
});

describe("STT: ส่งภาษาแอปเป็น hint ทุกครั้ง (ไม่ auto-detect เมื่อรู้ภาษา)", () => {
  for (const [lang, code] of [["th", "th"], ["lo", "lo"], ["en", "en"], ["zh-Hans", "zh"], ["ko", "ko"], ["vi", "vi"]] as const) {
    it(`${lang} → language=${code}`, async () => {
      let got: Record<string, unknown> = {};
      await runWhisper(env as Env, new Uint8Array(10).buffer, lang, async (i) => ((got = i), { text: "ok" }));
      expect(got.language).toBe(code);
      expect(got.task).toBe("transcribe");
    });
  }
  it("ไม่รู้ภาษา = ให้โมเดลเดา (ไม่ส่ง language)", async () => {
    let got: Record<string, unknown> = {};
    await runWhisper(env as Env, new Uint8Array(10).buffer, null, async (i) => ((got = i), { text: "ok" }));
    expect(got.language).toBeUndefined();
  });
});
