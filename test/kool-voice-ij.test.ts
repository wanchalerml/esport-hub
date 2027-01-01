/** #kool-voice-short I–J: ประโยคคั่นตอนค้นเว็บ (สัญญาณจากเซิร์ฟเวอร์ + ตัวเลือก) · กดค้างแล้วพูด (ค่าต่อผู้ใช้ + กฎกดสั้น/ยกเลิก) */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { pickFiller, PTT_MIN_MS, pttVerdict } from "../src/lib/say";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as A from "../src/server/services/assistant";
import * as S from "../src/server/services/support";
import { mkUser } from "./helpers";
import { loadLocale } from "../src/i18n/load";

const base = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1", AI_SEARCH_ENABLED: "1" } as Env;
const c = (id: string, e: Env = base) => makeCtx(e, id);
async function adult() {
  const id = await mkUser();
  await S.ackNotice(c(id));
  return id;
}

describe("I: สัญญาณค้นเว็บ → ประโยคคั่น", () => {
  it("คำถามที่ต้องค้นเว็บ = ส่ง event searching ก่อน say/delta (ครั้งเดียว) · คำถามธรรมดา = ไม่ส่ง", async () => {
    const id = await adult();
    const evs: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "อากาศกรุงเทพวันนี้เป็นไง", lang: "th", voice: true }, (e) => evs.push(e));
    const kinds = evs.map((e) => e.t);
    expect(kinds.filter((k) => k === "searching")).toHaveLength(1);
    expect(kinds.indexOf("searching")).toBeLessThan(kinds.indexOf("say"));
    const evs2: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "สวัสดี", lang: "th", voice: true }, (e) => evs2.push(e));
    expect(evs2.some((e) => e.t === "searching")).toBe(false);
  });
  it("pickFiller เลือกครบทุกแบบ ไม่หลุดขอบ · ทุกภาษามี 3 ประโยคไม่ว่าง (6 ภาษาที่แอปมี)", async () => {
    const l = ["a", "b", "c"];
    expect([0, 0.34, 0.67, 0.999, 1].map((r) => pickFiller(l, r))).toEqual(["a", "b", "c", "c", "c"]);
    for (const loc of ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const) {
      const v = (await loadLocale(loc)).u.sup.voice;
      const f = [v.filler1, v.filler2, v.filler3];
      expect(new Set(f).size, loc).toBe(3);
      for (const t of f) expect(t.trim().length, loc).toBeGreaterThan(3);
    }
    expect((await loadLocale("th")).u.sup.voice.filler1).toContain("คับ"); // #ixzy-voice: เด็กผู้ชายการ์ตูน
  });
});

describe("J: กดค้างแล้วพูด", () => {
  it("กฎปล่อยปุ่ม: < 300 ms = ไม่ส่ง · ยกเลิก = ไม่ส่ง · ปกติ = ส่ง", () => {
    expect(PTT_MIN_MS).toBe(300);
    expect(pttVerdict(299, false)).toBe("short");
    expect(pttVerdict(300, false)).toBe("send");
    expect(pttVerdict(5000, false)).toBe("send");
    expect(pttVerdict(5000, true)).toBe("cancel");
    expect(pttVerdict(10, true)).toBe("cancel");
  });
  it("ค่าเริ่ม auto · ตั้ง ptt ได้ · จำต่อคน · ไม่ล้างโหมดพูด/ชื่อ · ค่าแปลกถูกปฏิเสธ", async () => {
    const id = await adult();
    const other = await adult();
    expect((await A.myAssistant(c(id))).input).toBe("auto");
    await A.setSpeakMode(c(id), "full");
    expect(await A.setVoiceInput(c(id), "ptt")).toEqual({ input: "ptt" });
    const mine = await A.myAssistant(c(id));
    expect(mine.input).toBe("ptt");
    expect(mine.speak).toBe("full");
    await A.setAssistantName(c(id), "นีโอ");
    await A.setSpeakMode(c(id), "short");
    expect((await A.myAssistant(c(id))).input).toBe("ptt");
    expect((await A.myAssistant(c(other))).input).toBe("auto");
    await expect(A.setVoiceInput(c(id), "hold")).rejects.toMatchObject({ code: "invalid_mode" });
  });
  it("route PUT /api/assistant/voice-input ทำงาน + ต้องล็อกอิน", async () => {
    const id = await adult();
    const s = await createSession(c(id), id);
    const h = { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com", "Content-Type": "application/json" };
    const r = await SELF.fetch("https://example.com/api/assistant/voice-input", { method: "PUT", headers: h, body: JSON.stringify({ mode: "ptt" }) });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ input: "ptt" });
    expect((await SELF.fetch("https://example.com/api/assistant/voice-input", { method: "PUT", headers: { "Content-Type": "application/json", Origin: "https://example.com" }, body: "{}" })).status).toBeGreaterThanOrEqual(401);
  });
});
