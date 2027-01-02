/** #stt-room-accuracy: คำช่วยถอดเสียงในห้อง + เกณฑ์รับคำเกลา + คำดิบเก็บคู่ (ปิดเป็นค่าเริ่ม) */
import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { acceptRefine, isHintEcho, joinHints, refineTranscript, ROOM_WORDS } from "../src/server/translate/refine";
import { startDm } from "../src/server/services/dm";
import { ctxOf, mkUser } from "./helpers";

describe("คำช่วยถอดเสียง", () => {
  it("รวมคำ: ตัดซ้ำ ตัดอักขระควบคุม/ลูกน้ำ จำกัดยาวโดยไม่ตัดกลางคำ", () => {
    expect(joinHints(["โอ๊ต", "โอ๊ต", null, "ก", "a<b>\n,c", "AaiixZ"])).toBe("โอ๊ต, a b c, AaiixZ");
    const long = joinHints(Array.from({ length: 80 }, (_, i) => `name${i}xxxxx`), 100);
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long.split(", ").every((w) => /^name\d+xxxxx$/.test(w))).toBe(true);
  });
  it("โมเดลพ่นคำช่วยตอนเงียบ = ว่าง · พูดชื่อจริงในประโยค = เก็บ", () => {
    const h = joinHints(["โอ๊ต", "มายด์", ...ROOM_WORDS.th]);
    expect(isHintEcho("โอ๊ต, มายด์, AaiixZ, อิ๊กซี่", h)).toBe(true);
    expect(isHintEcho("โอ๊ตกับมายด์เล่น AaiixZ อยู่", h)).toBe(false);
    expect(isHintEcho("โอ๊ต", h)).toBe(false);
  });
});

describe("ขั้นเกลา: รับเฉพาะการแก้เล็กน้อย", () => {
  const RAW = "รู้สึกว่ามันยังแปรไม่ถูกนะ ตัวที่แปรอัตโนมัติ";
  it("คำพ้องเสียง = รับ · ไม่มั่นใจ/แต่งเพิ่ม/เปลี่ยนเลข/เปลี่ยนความหมาย/แปลเป็นภาษาอื่น = ใช้คำดิบ", () => {
    expect(acceptRefine(RAW, "รู้สึกว่ามันยังแปลไม่ถูกนะ ตัวที่แปลอัตโนมัติ", "th", true)).toBeNull();
    const no = (raw: string, out: string, why: string, sure = true) => expect(acceptRefine(raw, out, "th", sure), out).toBe(why);
    no(RAW, "รู้สึกว่ามันยังแปลไม่ถูกนะ ตัวที่แปลอัตโนมัติ", "not_sure", false);
    no(RAW, RAW, "same");
    no("โอนมาแล้วนะ", "โอนมาแล้วนะครับ ขอบคุณมาก", "length");
    no("ค่าห้องเดือนละ 4500 บาทนะครับ", "ค่าห้องเดือนละ 4800 บาทนะครับ", "numbers");
    no("เจอกันตอนสองทุ่มที่หน้าห้างนะครับ", "เจอกันตอนสามทุ่มที่หน้าห้างนะครับ", "numbers");
    no("พรุ่งนี้เราว่าจะไม่ไปด้วยแล้วนะแก", "พรุ่งนี้เราว่าจะได้ไปด้วยแล้วนะแก", "meaning");
  });
  it("คำถอด = ข้อมูล (อยู่ช่อง user) · JSON เสีย/โมเดลล้ม = คำดิบ · นับ neurons จาก token จริง", async () => {
    let seen: { role: string; content: string }[] = [];
    const ok = await refineTranscript(async (_m, i) => {
      seen = i.messages as typeof seen;
      return { response: '{"text":"รู้สึกว่ามันยังแปลไม่ถูกนะ ตัวที่แปลอัตโนมัติ","sure":true}', usage: { prompt_tokens: 300, completion_tokens: 40 } };
    }, RAW, "th", "โอ๊ต");
    expect(ok).toMatchObject({ note: "accepted", text: "รู้สึกว่ามันยังแปลไม่ถูกนะ ตัวที่แปลอัตโนมัติ" });
    expect(ok.neurons).toBeGreaterThan(3);
    expect(seen[0].content).not.toContain(RAW);
    expect((await refineTranscript(async () => ({ response: "แปลไม่ถูกครับ" }), RAW, "th")).text).toBeNull();
    expect(await refineTranscript(async () => Promise.reject(new Error("500")), RAW, "th")).toMatchObject({ text: null, note: "error" });
  });
});

describe("ห้องแชทจริง (DO)", () => {
  it("ค่าเริ่ม = ปิด: ไม่ส่งชื่อ ไม่เกลา · เปิดแล้ว: ชื่อคู่สนทนาเข้าคำช่วย คำดิบเก็บคู่ เจ้าของแก้แล้วไม่ถูกทับ", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const [x, y] = a < b ? [a, b] : [b, a];
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
    await env.DB.prepare("UPDATE profiles SET display_name = 'พี่โอ๊ต' WHERE id = ?").bind(b).run();
    const room = `dm:${await startDm(ctxOf(a), b)}`;
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    await stub.sendMessage(room, a, { content: "hi" });
    await runInDurableObject(stub, async (inst, st) => {
      type Out = { text: string; raw?: string | null; edited: boolean };
      const o = inst as unknown as { env: Record<string, unknown>; getFile: unknown; transcribeFile: (r: string, u: string, k: string, redo?: unknown) => Promise<Out>; correctTranscript: (r: string, u: string, k: string, t: string) => Promise<unknown> };
      const keep = o.env;
      const prompts: (string | undefined)[] = [];
      let refines = 0;
      const AI = {
        run: async (_m: string, i: { audio?: string; initial_prompt?: string }) => {
          if (i.audio) {
            prompts.push(i.initial_prompt);
            return { text: "พี่โอ๊ตบอกว่ามันยังแปรไม่ถูกนะ", segments: [{ text: "พี่โอ๊ตบอกว่ามันยังแปรไม่ถูกนะ" }] };
          }
          refines++;
          return { response: '{"text":"พี่โอ๊ตบอกว่ามันยังแปลไม่ถูกนะ","sure":true}', usage: { prompt_tokens: 300, completion_tokens: 40 } };
        },
      };
      const file = (k: string) => st.storage.sql.exec("INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at, gone, dur) VALUES (?, ?, 'v', 'webm', 1, 1, 0, 9e15, 0, 2000)", k, a);
      o.getFile = async () => ({ author: a, data: new ArrayBuffer(8), meta: { voice: { dur: 2000 }, ext: "webm" } });
      try {
        file("k1");
        file("k2");
        o.env = { ...keep, AI_MOCK: "0", AI };
        expect(await o.transcribeFile(room, b, "k1")).toMatchObject({ text: "พี่โอ๊ตบอกว่ามันยังแปรไม่ถูกนะ", raw: null });
        expect(prompts[0] ?? "").not.toContain("โอ๊ต");
        expect(refines).toBe(0);
        o.env = { ...keep, AI_MOCK: "0", AI, STT_ROOM_HINTS: "1", STT_REFINE: "1" };
        const r = await o.transcribeFile(room, b, "k2");
        expect(r).toMatchObject({ text: "พี่โอ๊ตบอกว่ามันยังแปลไม่ถูกนะ", raw: "พี่โอ๊ตบอกว่ามันยังแปรไม่ถูกนะ", edited: false });
        expect(prompts[1]).toMatch(/^พี่โอ๊ต, /);
        expect(await o.transcribeFile(room, a, "k2")).toMatchObject({ cached: true, raw: "พี่โอ๊ตบอกว่ามันยังแปรไม่ถูกนะ" });
        await o.correctTranscript(room, a, "k2", "พี่โอ๊ตบอกว่าแปลยังไม่ถูกเลย");
        expect(await o.transcribeFile(room, b, "k2")).toMatchObject({ text: "พี่โอ๊ตบอกว่าแปลยังไม่ถูกเลย", edited: true, raw: null });
        expect(refines).toBe(1);
      } finally {
        o.env = keep;
      }
    });
  });
});
