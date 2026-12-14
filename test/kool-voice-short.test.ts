/** #kool-voice-short: <say> ใจความสั้นสำหรับพูด + คำตอบเต็มสำหรับแชท (AI 1 ครั้ง) · ถอดเสียงโหมดสนทนา: ภาษาเสมอ + คำศัพท์บริบท · flag voice ไป brain */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { buildRequest, DEFAULT_PERSONA, EMOTIONS, SAY_RULE, splitEmotion, systemPrompt, voiceNote } from "../src/server/ai/brain";
import { cleanSay, firstSentences, SayStream, splitSay, speakable } from "../src/lib/say";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import * as V from "../src/server/services/support-voice";
import { mkUser } from "./helpers";

const mEnv = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const c = (id: string) => makeCtx(mEnv, id);

/** ป้อนทีละ n ตัวอักษร (ทดสอบแท็กขาดกลางชิ้นทุกตำแหน่ง) */
function run(text: string, n: number) {
  const out = { say: [] as string[], text: "" };
  const s = new SayStream((x) => out.say.push(x), (t) => (out.text += t));
  for (let i = 0; i < text.length; i += n) s.push(text.slice(i, i + n));
  s.end();
  return out;
}

describe("splitSay / SayStream", () => {
  const full = "<say>BTC ราว 3 ล้านบาท ตลาดต่างกันนิดหน่อยครับ</say>\nราคา Bitcoin แต่ละตลาด:\n- Bitkub 3,010,000\n🔗 ที่มา — https://example.com/btc";
  it("แยก say กับคำตอบเต็ม · ทุกขนาดชิ้น (1–9 ตัว) ได้ผลเหมือนกัน · say ออกครั้งเดียว", () => {
    const want = splitSay(full);
    expect(want.say).toBe("BTC ราว 3 ล้านบาท ตลาดต่างกันนิดหน่อยครับ");
    expect(want.text).toBe("ราคา Bitcoin แต่ละตลาด:\n- Bitkub 3,010,000\n🔗 ที่มา — https://example.com/btc");
    for (let n = 1; n <= 9; n++) {
      const r = run(full, n);
      expect(r.say).toEqual([want.say]);
      expect(r.text).toBe(want.text);
    }
  });
  it("ไม่มี <say> = ผ่านทั้งหมดเป็นคำตอบเต็ม (ไม่หน่วง ไม่ทิ้งอะไร)", () => {
    for (const n of [1, 3, 50]) expect(run("สวัสดีครับ มีอะไรให้ช่วยไหม", n)).toEqual({ say: [], text: "สวัสดีครับ มีอะไรให้ช่วยไหม" });
    expect(splitSay("ข้อความธรรมดา")).toEqual({ say: null, text: "ข้อความธรรมดา" });
    expect(run("<b>ตัวหนา</b> ปกติ", 2).text).toBe("<b>ตัวหนา</b> ปกติ"); // แท็กอื่นที่ขึ้นต้น < ไม่ถูกกลืน
  });
  it("มีแต่ <say> (คำตอบสั้นพอพูดได้เลย) = คำตอบเต็มคือ say", () => {
    expect(splitSay("<say>ได้เลยครับ</say>")).toEqual({ say: "ได้เลยครับ", text: "ได้เลยครับ" });
    expect(run("<say>ได้เลยครับ</say>", 2)).toEqual({ say: ["ได้เลยครับ"], text: "" });
  });
  it("ช่องว่าง/ขึ้นบรรทัดก่อน-หลังแท็ก · ตัวพิมพ์ใหญ่ · ไม่ปิดแท็ก = ไม่ทิ้งข้อความ", () => {
    expect(splitSay("\n  <SAY>สั้น</SAY>\n\nเต็ม").text).toBe("เต็ม");
    expect(splitSay("<say>ไม่ปิดแท็ก ข้อความยังอยู่")).toEqual({ say: null, text: "ไม่ปิดแท็ก ข้อความยังอยู่" });
    const long = `<say>${"ก".repeat(900)}`;
    expect(run(long, 7).say).toEqual([]); // ลืมปิด + ยาวเกินเพดาน = ปล่อยเป็นข้อความ
    expect(run(long, 7).text.length).toBeGreaterThan(800);
  });
  it("say ถูกล้าง: ไม่มีลิงก์/อีโมจิ/markdown/แท็ก · ไม่เกินเพดาน · ตัดที่ขอบคำ", () => {
    expect(cleanSay("**ราคา** 3 ล้าน 👍 ดูที่ https://x.io/a และ /settings/profile [MEMO: x]")).toBe("ราคา 3 ล้าน ดูที่ และ");
    const s = cleanSay(`${"คำยาว ".repeat(100)}`);
    expect(s.length).toBeLessThanOrEqual(240);
    expect(s.endsWith("คำยาว")).toBe(true); // ตัดที่ขอบคำ ไม่ตัดกลางคำ
  });
  it("ไม่แตะแท็กอารมณ์ 6 ตัว: splitEmotion ตัดก่อน แล้ว splitSay ทำงานกับที่เหลือ", () => {
    for (const e of EMOTIONS) {
      const r = splitEmotion(`<${e}><say>สั้น ๆ ครับ</say>ยาวหน่อยครับ`);
      expect(r.emotion).toBe(e);
      expect(splitSay(r.text)).toEqual({ say: "สั้น ๆ ครับ", text: "ยาวหน่อยครับ" });
    }
  });
});

describe("ไม่มี <say> → พูด 2 ประโยคแรก (ตัดลิงก์)", () => {
  it("firstSentences: จุด/! /? แบ่งประโยค · ไทยไม่มีจุดตัดตามความยาวที่ช่องว่าง", () => {
    expect(firstSentences("วันนี้อากาศดี. พรุ่งนี้ฝนตก! มะรืนนี้แดดจัด? จบ")).toBe("วันนี้อากาศดี. พรุ่งนี้ฝนตก!");
    const th = "คำตอบภาษาไทยยาว ".repeat(40);
    const r = firstSentences(th);
    expect(r.length).toBeLessThanOrEqual(240);
    expect(r.length).toBeGreaterThan(100);
    expect(firstSentences("")).toBe("");
  });
  it("speakable: ตัดลิงก์/แหล่งที่มา/อีโมจิ (ตัวเดิมของเซิร์ฟเวอร์ยังผ่าน)", () => {
    expect(speakable("ไปที่ /settings/profile ได้เลย 👍\n🔗 TMD — https://tmd.go.th/")).toBe("ไปที่ ได้เลย");
    expect(V.speakable("ไปที่ /settings/profile ได้เลย 👍\n🔗 TMD — https://tmd.go.th/")).toBe("ไปที่ ได้เลย");
  });
});

describe("brain: flag voice", () => {
  const base = { persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], question: "ราคา BTC", userHash: "h" };
  const tail = (b: ReturnType<typeof buildRequest>["body"]) => String((b.messages.at(-1) as { content: string }).content);
  it("voice = หมายเหตุ <voice> (ถอดเสียงอาจผิด + กฎ <say>) ท้ายสุด · ไม่ใช่ = ไม่มี · system ที่ cache เหมือนเดิมทุกไบต์", () => {
    const a = buildRequest({ ...base });
    const b = buildRequest({ ...base, voice: true });
    expect(tail(a.body)).not.toContain("<voice>");
    expect(tail(b.body)).toContain("<voice>");
    expect(tail(b.body)).toContain("speech-to-text");
    expect(tail(b.body)).toContain(SAY_RULE);
    expect(JSON.stringify(b.body.system)).toBe(JSON.stringify(a.body.system)); // ไม่แตก cache
    expect(voiceNote(false)).toBe("");
    expect(b.promptTokens).toBeGreaterThan(a.promptTokens);
    expect(systemPrompt(DEFAULT_PERSONA, "th")).not.toContain("<say>"); // กฎ say ไม่อยู่ใน system prompt ที่ cache
  });
});

describe("askSupport: โหมดเสียง", () => {
  async function ask(id: string, text: string, voice: boolean) {
    const evs: S.AskEvent[] = [];
    await S.askSupport(c(id), { text, lang: "th", voice }, (e) => evs.push(e));
    return { evs, done: (evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>).message! };
  }
  async function adult() {
    const id = await mkUser();
    await S.ackNotice(c(id));
    return id;
  }
  it("voice: ส่ง event say ก่อนคำตอบเต็ม · เก็บ/แสดงเฉพาะคำตอบเต็ม (ไม่มี <say>) · say ไม่มีลิงก์", async () => {
    const id = await adult();
    await S.adminSaveKb(c(await adminUser()), { question: "วิธีเปลี่ยนรูปโปรไฟล์", answer: "ไปที่ ตั้งค่า > โปรไฟล์ แล้วแตะรูป เพื่อเลือกรูปใหม่ได้เลย", link: "/settings/profile" }).catch(() => {});
    const { evs, done } = await ask(id, "เปลี่ยนรูปโปรไฟล์ยังไง", true);
    const iSay = evs.findIndex((e) => e.t === "say");
    const iDelta = evs.findIndex((e) => e.t === "delta");
    expect(iSay).toBeGreaterThanOrEqual(0);
    expect(iDelta === -1 || iSay < iDelta).toBe(true); // say มาก่อนคำตอบเต็ม
    const say = (evs[iSay] as { text: string }).text;
    expect(say).not.toMatch(/https?:|\/settings|<\/?say>/);
    const shown = evs.filter((e): e is Extract<S.AskEvent, { t: "delta" }> => e.t === "delta").map((e) => e.text).join("");
    expect(shown).not.toMatch(/<\/?say>/);
    expect(done.content).not.toMatch(/<\/?say>/);
    expect(done.content.length).toBeGreaterThan(0);
    const row = await env.DB.prepare("SELECT content FROM support_messages WHERE id = ?").bind(done.id).first<{ content: string }>();
    expect(row!.content).toBe(done.content);
  });
  it("ไม่ใช่โหมดเสียง = ไม่มี event say (ข้อความเหมือนเดิม)", async () => {
    const id = await adult();
    const { evs, done } = await ask(id, "เมืองหลวงญี่ปุ่นคืออะไร", false);
    expect(evs.some((e) => e.t === "say")).toBe(false);
    expect(done.content).toContain("โตเกียว");
  });
  it("คำตอบสั้นพอพูด: say = คำตอบเต็ม (ไม่ซ้ำสองรอบ)", async () => {
    const id = await adult();
    const { evs, done } = await ask(id, "ขอบคุณนะ", true);
    const say = (evs.find((e) => e.t === "say") as { text: string }).text;
    expect(done.content).toBe(say);
  });
});
async function adminUser() {
  const id = await mkUser();
  await env.DB.prepare("INSERT OR IGNORE INTO app_admins (user_id, is_super, created_at) VALUES (?, 1, 0)").bind(id).run();
  return id;
}

describe("ถอดเสียงโหมดสนทนา: ภาษา + คำศัพท์บริบท", () => {
  it("ไม่มี lang จาก client = ใช้ภาษาโปรไฟล์ (ไม่ปล่อยให้เดา) · lang แปลก = ค่าเริ่มของแอป", async () => {
    const id = await mkUser();
    await env.DB.prepare("UPDATE profiles SET ui_locale = 'ko' WHERE id = ?").bind(id).run();
    expect(await V.sttLangFor(c(id), id, null)).toBe("ko");
    expect(await V.sttLangFor(c(id), id, "en")).toBe("en");
    expect(await V.sttLangFor(c(id), id, "xx")).toBe("ko");
    const none = await mkUser();
    await env.DB.prepare("UPDATE profiles SET ui_locale = NULL, locale = NULL WHERE id = ?").bind(none).run();
    expect(await V.sttLangFor(c(none), none, undefined)).toBe("th");
  });
  it("transcribeSupport ส่ง language + initial_prompt ทุกครั้ง (ทดสอบผ่าน runWhisper จำลอง)", async () => {
    const id = await mkUser();
    await S.ackNotice(c(id));
    const e2 = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "0", AI_ADMIN_ENABLED: "1" } as Env; // ไม่ใช่ mock ของ transcribeSupport = ผ่าน runWhisper (โหมดจำลองของ stt.ts รายงาน lang/vocab)
    const webm = new Uint8Array(200);
    webm.set([0x1a, 0x45, 0xdf, 0xa3]);
    webm.set(new TextEncoder().encode("..webm..A_OPUS.."), 4);
    const r = await V.transcribeSupport(makeCtx(e2, id), webm.buffer, 2000, null);
    expect(r.text).toMatch(/lang=th/); // ไม่มี lang = โปรไฟล์/ค่าเริ่ม ไม่ใช่ auto-detect
    expect(r.text).toMatch(/vocab=\d+/);
  });
  it("buildSttPrompt: ชื่อผู้ช่วย/ผู้ใช้ + คำแอป + 2–3 ข้อความล่าสุดของเธรด (ท้ายสุด) · ไม่เกินเพดาน · ไม่มีลิงก์", async () => {
    const id = await mkUser();
    await env.DB.prepare("UPDATE profiles SET display_name = 'ต้นกล้า' WHERE id = ?").bind(id).run();
    await S.ackNotice(c(id));
    await env.DB.prepare("INSERT INTO ai_assistant_prefs (user_id, name, updated_at) VALUES (?, 'น้องบอท', 0)").bind(id).run();
    const t = await env.DB.prepare("SELECT id FROM support_threads WHERE user_id = ?").bind(id).first<{ id: string }>();
    const now = Date.now();
    for (const [i, [role, content]] of [["user", "ราคา BTC วันนี้เท่าไหร่"], ["ai", "ตอนนี้ประมาณ 3 ล้านบาท 🔗 https://x.io/btc"], ["user", "แล้ว ETH ล่ะ"], ["user", "เก่าสุดไม่ควรเข้า"]].entries())
      await env.DB.prepare("INSERT INTO support_messages (id, thread_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), t!.id, role, content, now - 10_000 + i).run();
    const p = await V.buildSttPrompt(c(id), id, t!.id, "th");
    expect(p.length).toBeLessThanOrEqual(V.STT_PROMPT_MAX);
    for (const w of ["น้องบอท", "ต้นกล้า", "Arena", "KOOL", "BTC"]) expect(p).toContain(w);
    expect(p).not.toMatch(/https?:/);
    const tailText = p.slice(p.lastIndexOf(". ") + 2);
    expect(tailText).toContain("แล้ว ETH ล่ะ"); // ข้อความล่าสุดอยู่ท้าย prompt
    expect(p).not.toContain("ลืม"); // ไม่มีข้อความนอก 3 ล่าสุดเกิน
  });
});
