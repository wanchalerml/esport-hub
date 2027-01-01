/** #esport-ai-assistant: ตั้งชื่อ (กรองคำหยาบ/แอบอ้าง) · ความจำ (ยินยอมก่อน · ผู้เยาว์ปิด · ไม่จำข้อมูลอ่อนไหว · ลืม/ลบ · เจ้าของเท่านั้น · export) */
import { spokenNames } from "../src/lib/assistant-name";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as A from "../src/server/services/assistant";
import * as S from "../src/server/services/support";
import { exportMyData } from "../src/server/services/privacy";
import { birthForAge, mkUser } from "./helpers";

const mEnv = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const c = (id: string) => makeCtx(mEnv, id);
async function ask(id: string, text: string) {
  const evs: S.AskEvent[] = [];
  await S.askSupport(c(id), { text, lang: "th" }, (e) => evs.push(e));
  return (evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>).message!;
}
async function adult() {
  const id = await mkUser();
  await S.ackNotice(c(id));
  return id;
}

describe("ชื่อผู้ช่วย", () => {
  it("ค่าเริ่ม น้อง AaiixZ · ตั้งชื่อได้ · ใช้ใน prompt (AI แทนตัวเองด้วยชื่อนั้น)", async () => {
    const id = await adult();
    expect(await A.myAssistant(c(id))).toMatchObject({ name: "น้อง AaiixZ", custom: false, defaultName: "น้อง AaiixZ" });
    expect((await A.myAssistant(c(id), "en")).name).toBe("AaiixZ");
    expect((await ask(id, "สวัสดี")).content).toContain("น้อง AaiixZ");
    await A.setAssistantName(c(id), "น้องบอท");
    expect((await A.myAssistant(c(id))).name).toBe("น้องบอท");
    expect((await ask(id, "สวัสดี")).content).toContain("น้องบอท");
  });
  it("#ai-name: ตั้งชื่อเองแล้วไม่เปลี่ยน (แม้ชื่อ KOOL) · พิมพ์ชื่อเริ่มต้น = กลับเป็นค่าเริ่ม · ชื่อแอบอ้างที่มี AaiixZ ยังห้าม", async () => {
    const id = await adult();
    await A.setAssistantName(c(id), "KOOL");
    expect(await A.myAssistant(c(id))).toMatchObject({ name: "KOOL", custom: true });
    await A.setAssistantName(c(id), "น้อง aaiixz");
    expect(await A.myAssistant(c(id))).toMatchObject({ name: "น้อง AaiixZ", custom: false });
    await expect(A.setAssistantName(c(id), "ทีม AaiixZ")).rejects.toThrow("name_not_allowed");
  });
  it("#ai-name: persona ของแอดมินเปลี่ยนแค่ชื่อ (KOOLAB ไม่แตะ) · เสียงไทยอ่าน อิ๊กซี่ เฉพาะข้อความไทย", () => {
    const p = { name: "KOOL", role: "ผู้ช่วย AI", tone: "สุภาพ", rules: ["เรียกตัวเองว่า KOOL เสมอ"], facts: ["หุ่นอ้างอิง KOOLAB"] };
    expect(S.personaAs(p, "น้อง AaiixZ")).toEqual({ ...p, name: "น้อง AaiixZ", rules: ["เรียกตัวเองว่า น้อง AaiixZ เสมอ"] });
    expect([spokenNames("ผมน้อง AaiixZ ครับ"), spokenNames("I am AaiixZ")]).toEqual(["ผมน้องอิ๊กซี่ ครับ", "I am AaiixZ"]);
  });
  it("ห้ามยาวเกิน 20 · ห้ามแอบอ้างแอดมิน/ทีมงาน", async () => {
    const id = await adult();
    await expect(A.setAssistantName(c(id), "ก".repeat(21))).rejects.toThrow("name_too_long");
    for (const n of ["แอดมิน", "Admin Bot", "ทีมงาน Arena", "Official"]) await expect(A.setAssistantName(c(id), n)).rejects.toThrow("name_not_allowed");
  });
});

describe("ความจำเฉพาะคน", () => {
  it("ผู้ใหญ่: ต้องยินยอมก่อนเปิดครั้งแรก → จำชื่อเรียก → จำได้ในแชทถัดไป", async () => {
    const id = await adult();
    await expect(A.setMemory(c(id), true)).rejects.toThrow("memory_consent_required");
    await A.setMemory(c(id), true, true);
    await ask(id, "ชื่อเล่นของผมคือ ต้น");
    const m = await A.myAssistant(c(id));
    expect(m.memory.notes.map((n) => n.note)).toContain("เรียกผู้ใช้ว่า ต้น");
    expect((await ask(id, "จำได้ไหมผมชื่ออะไร")).content).toContain("ต้น");
  });
  it("ปิดความจำ = ไม่จำ ไม่ส่งความจำไป AI", async () => {
    const id = await adult();
    await ask(id, "ชื่อเล่นของผมคือ เอ");
    expect((await A.myAssistant(c(id))).memory.notes).toHaveLength(0);
  });
  it("ไม่จำข้อมูลอ่อนไหว (เบอร์โทร)", async () => {
    const id = await adult();
    await A.setMemory(c(id), true, true);
    const r = await ask(id, "เบอร์ผม 0812345678");
    expect(r.content).not.toContain("MEMO");
    expect((await A.myAssistant(c(id))).memory.notes).toHaveLength(0);
    for (const s of ["ผมเป็นโรคซึมเศร้า", "นับถือศาสนาคริสต์", "บ้านเลขที่ 12 ซอย 5", "รหัสผ่านคือ abc", "อีเมล a@b.co"]) expect(A.isSensitive(s)).toBe(true);
    expect(A.isSensitive("ชอบเล่น ROV")).toBe(false);
  });
  it("\"ลืมเรื่อง …\" ในแชท + ลบทีละข้อ/ทั้งหมด", async () => {
    const id = await adult();
    await A.setMemory(c(id), true, true);
    await A.rememberNotes(c(id), id, ["ชอบเล่น ROV", "เล่น Valorant ตอนดึก"]);
    const r = await ask(id, "ลืมเรื่อง ROV");
    expect(r.content).toContain("ลืม");
    expect((await A.myAssistant(c(id))).memory.notes.map((n) => n.note)).toEqual(["เล่น Valorant ตอนดึก"]);
    const [n] = (await A.myAssistant(c(id))).memory.notes;
    await A.deleteMemory(c(id), n.id);
    expect((await A.myAssistant(c(id))).memory.notes).toHaveLength(0);
    await A.rememberNotes(c(id), id, ["a1", "a2"]);
    await A.clearMemory(c(id));
    expect((await A.myAssistant(c(id))).memory.notes).toHaveLength(0);
  });
  it("ความจำของใครใช้กับคนนั้นเท่านั้น (ลบของคนอื่นไม่ได้)", async () => {
    const a = await adult();
    const b = await adult();
    await A.setMemory(c(a), true, true);
    await A.rememberNotes(c(a), a, ["ความลับของเอ"]);
    expect((await A.myAssistant(c(b))).memory.notes).toHaveLength(0);
    const [n] = (await A.myAssistant(c(a))).memory.notes;
    await A.deleteMemory(c(b), n.id);
    expect((await A.myAssistant(c(a))).memory.notes).toHaveLength(1);
  });
  it("ผู้เยาว์: ปิดเป็นค่าเริ่ม · เปิดไม่ได้ถ้าไม่มีความยินยอมผู้ปกครอง", async () => {
    const id = await mkUser({ birth: birthForAge(15), zone: "la" });
    await S.ackNotice(c(id));
    const m = await A.myAssistant(c(id));
    expect(m.memory).toMatchObject({ on: false, minor: true, allowed: false });
    await expect(A.setMemory(c(id), true, true)).rejects.toThrow("memory_parent_consent_required");
  });
  it("เพดานขนาด ≈ 300 token (ลบเก่าสุดก่อน)", async () => {
    const id = await adult();
    await A.setMemory(c(id), true, true);
    await A.rememberNotes(c(id), id, Array.from({ length: 30 }, (_, i) => `เกมที่ชอบลำดับ ${i} ${"x".repeat(40)}`));
    const notes = (await A.myAssistant(c(id))).memory.notes;
    expect(notes.length).toBeLessThanOrEqual(A.MEMORY_MAX_NOTES);
    expect(notes.reduce((s, n) => s + n.note.length, 0)).toBeLessThanOrEqual(A.MEMORY_MAX_CHARS);
    expect(notes.at(-1)?.note).toContain("ลำดับ 29");
  });
  it("ดาวน์โหลดข้อมูล PDPA รวมชื่อผู้ช่วย + ความจำ + บทสนทนา", async () => {
    const id = await adult();
    await A.setAssistantName(c(id), "Mochi");
    await A.setMemory(c(id), true, true);
    await A.rememberNotes(c(id), id, ["ชอบแมว"]);
    const d = (await exportMyData(c(id))) as unknown as { ai_assistant: { name: string }; ai_memory: { note: string }[]; ai_assistant_chat: unknown[] };
    expect(d.ai_assistant.name).toBe("Mochi");
    expect(d.ai_memory[0].note).toBe("ชอบแมว");
  });
});
