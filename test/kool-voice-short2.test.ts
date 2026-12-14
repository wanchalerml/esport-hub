/** #kool-voice-short2: max_tokens = ยังมีต่อ + สถิติ · ตัดหัวคลิปพูดแทรก (WAV) · คำบรรยายสด (ค่าต่อผู้ใช้) · สอบเทียบเสียงสะท้อนต่อเครื่อง (จำลอง) */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { BARGE_HOLD_MS, BARGE_RMS_MAX, BARGE_RMS_SPEAKING, BargeDetector, CAL_MS, EchoCalibrator, downsample, encodeWav, leadTrimMs } from "../src/lib/say";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as A from "../src/server/services/assistant";
import * as S from "../src/server/services/support";
import * as V from "../src/server/services/support-voice";
import { mkUser } from "./helpers";
import { loadLocale } from "../src/i18n/load";

const base = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const c = (id: string) => makeCtx(base, id);
async function adult() {
  const id = await mkUser();
  await S.ackNotice(c(id));
  return id;
}

describe("1: คำตอบถูกตัดเพราะ max_tokens", () => {
  it("ถูกตัด = ส่ง event cutoff + ต่อท้ายแชทว่ายังมีต่อ + นับสถิติแยกโมเดล · ตอบจบปกติ = ไม่มี", async () => {
    const id = await adult();
    const before = (await S.modelSpend(base.DB, Date.now())).reduce((n, m) => n + m.truncated, 0);
    const evs: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "ช่วยตอบยาวมาก ๆ หน่อย", lang: "th", voice: true }, (e) => evs.push(e));
    const cut = evs.find((e) => e.t === "cutoff") as Extract<S.AskEvent, { t: "cutoff" }>;
    expect(cut.note).toContain("ต่อ");
    const done = evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>;
    expect(done.message!.content).toContain(cut.note);
    expect((await S.modelSpend(base.DB, Date.now())).reduce((n, m) => n + m.truncated, 0)).toBe(before + 1);
    const evs2: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "สวัสดี", lang: "th", voice: true }, (e) => evs2.push(e));
    expect(evs2.some((e) => e.t === "cutoff")).toBe(false);
    expect((await S.modelSpend(base.DB, Date.now())).reduce((n, m) => n + m.truncated, 0)).toBe(before + 1);
  });
  it("ข้อความ 'ยังมีต่อ' ครบ 6 ภาษา + คำแปลการ์ดแอดมิน", async () => {
    for (const loc of ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const) {
      const id = await adult();
      const evs: S.AskEvent[] = [];
      await S.askSupport(c(id), { text: "too long answer please", lang: loc, voice: true }, (e) => evs.push(e));
      const cut = evs.find((e) => e.t === "cutoff") as Extract<S.AskEvent, { t: "cutoff" }> | undefined;
      expect(cut?.note.length ?? 0, loc).toBeGreaterThan(5);
      expect((await loadLocale(loc)).u.sup.adminUi.truncated.length, loc).toBeGreaterThan(2);
    }
  });
});

describe("1: ตัดความเงียบหัวคลิปพูดแทรก", () => {
  it("leadTrimMs: ตัดเฉพาะเมื่อคุ้ม · เหลือหัวคำ 300 ms + ช่วงยืนยัน 400 ms", () => {
    expect(leadTrimMs(0)).toBe(0);
    expect(leadTrimMs(900)).toBe(0); // 900-700 = 200 < 300 = ไม่คุ้ม
    expect(leadTrimMs(1000)).toBe(300);
    expect(leadTrimMs(2000)).toBe(2000 - BARGE_HOLD_MS - 300);
  });
  it("encodeWav/downsample: ส่วนหัว RIFF ถูกต้อง · ขนาดตรง · 48k→16k ได้ 1/3", () => {
    const pcm = new Float32Array(48000).map((_, i) => Math.sin(i / 20) * 0.5);
    const d = downsample(pcm, 48000);
    expect(d.length).toBe(16000);
    const w = encodeWav(d, 16000);
    expect(w.length).toBe(44 + 16000 * 2);
    expect(String.fromCharCode(...w.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...w.subarray(8, 12))).toBe("WAVE");
    expect(new DataView(w.buffer).getUint32(24, true)).toBe(16000);
    expect(V.speechFile(w)).toBe("wav");
  });
  it("เซิร์ฟเวอร์ถอดเสียง WAV ที่ตัดหัวแล้วได้ · ไฟล์ขยะยังถูกปฏิเสธ", async () => {
    const id = await adult();
    const w = encodeWav(new Float32Array(16000).fill(0.1), 16000);
    const r = await V.transcribeSupport(c(id), w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength) as ArrayBuffer, 1000, "th");
    expect(r.text.length).toBeGreaterThan(0);
    await expect(V.transcribeSupport(c(id), new Uint8Array(100).fill(7).buffer, 1000, "th")).rejects.toMatchObject({ code: "unsupported_file" });
  });
});

describe("2: คำบรรยายสด (ค่าต่อผู้ใช้)", () => {
  it("ค่าเริ่ม เปิด · ปิดได้ · จำต่อคน · ไม่ล้างค่าอื่น · ค่าแปลกถูกปฏิเสธ · route ทำงาน", async () => {
    const id = await adult();
    const other = await adult();
    expect((await A.myAssistant(c(id))).caption).toBe(true);
    await A.setVoiceInput(c(id), "ptt");
    expect(await A.setVoiceCaption(c(id), false)).toEqual({ caption: false });
    const mine = await A.myAssistant(c(id));
    expect(mine.caption).toBe(false);
    expect(mine.input).toBe("ptt");
    await A.setSpeakMode(c(id), "full"); // บันทึกค่าอื่นต้องไม่ย้อนค่าคำบรรยายกลับเป็นเปิด
    expect((await A.myAssistant(c(id))).caption).toBe(false);
    expect((await A.myAssistant(c(other))).caption).toBe(true);
    await expect(A.setVoiceCaption(c(id), "yes")).rejects.toMatchObject({ code: "invalid_mode" });
    const s = await createSession(c(id), id);
    const h = { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com", "Content-Type": "application/json" };
    const r = await SELF.fetch("https://example.com/api/assistant/voice-caption", { method: "PUT", headers: h, body: JSON.stringify({ on: true }) });
    expect(await r.json()).toEqual({ caption: true });
  });
});

describe("3: สอบเทียบเสียงสะท้อนต่อเครื่อง (จำลอง — ต้องให้คนทดสอบมือถือจริงอีกครั้ง)", () => {
  /** ป้อนเสียงสะท้อนคงที่ (มีสั่นเล็กน้อย) ทุก ~16 ms เป็นเวลา ms */
  const feedEcho = (cal: EchoCalibrator, level: number, ms: number, t0 = 1000) => {
    let t = t0;
    for (let i = 0; i < ms / 16; i++, t += 16) cal.feed(level * (0.85 + 0.3 * ((i * 7) % 10) / 10), t);
    return t;
  };
  it("หูฟัง/ไม่มีเสียงสะท้อน = ใช้เกณฑ์เดิม", () => {
    const cal = new EchoCalibrator();
    feedEcho(cal, 0.003, CAL_MS + 200);
    expect(cal.state).toBe("default");
    expect(cal.speaking).toBe(BARGE_RMS_SPEAKING);
  });
  it("วัดไม่พอ (เฟรมน้อย/เวลาไม่ถึง) = ยัง pending ไม่เปลี่ยนเกณฑ์ · AI หยุดพูดกลางทาง ไม่นับเวลาเงียบ", () => {
    const cal = new EchoCalibrator();
    feedEcho(cal, 0.08, 800);
    expect(cal.state).toBe("pending");
    cal.gap();
    feedEcho(cal, 0.08, 800, 60_000); // รอบพูดถัดไป: สะสมต่อ ไม่นับช่องว่างระหว่างรอบ
    expect(cal.state).toBe("pending");
    feedEcho(cal, 0.08, 600, 62_000);
    expect(cal.state).not.toBe("pending");
  });
  it("เสียงลำโพงดังจนทะลุเกณฑ์เดิม → ยกเกณฑ์ขึ้นเหนือเสียงสะท้อน · เสียงสะท้อน 20 วิ = 0 ครั้งที่แทรกผิด · ผู้ใช้พูดดังกว่ายังแทรกได้", () => {
    // ก่อนสอบเทียบ: เสียงสะท้อน ~0.14 ทะลุเกณฑ์เดิม 0.12 → แทรกผิด
    const naive = new BargeDetector();
    let falseBefore = 0;
    for (let t = 0; t < 20_000; t += 16) if (naive.feed(0.14 * (0.9 + 0.2 * ((t / 16) % 5) / 5), t, true)) falseBefore++;
    expect(falseBefore).toBeGreaterThan(0);
    const cal = new EchoCalibrator();
    feedEcho(cal, 0.14, CAL_MS + 200);
    expect(cal.state).toBe("raised");
    expect(cal.speaking).toBeGreaterThan(0.14 * 1.15);
    expect(cal.speaking).toBeLessThanOrEqual(BARGE_RMS_MAX);
    const det = new BargeDetector();
    let falseAfter = 0;
    for (let t = 0; t < 20_000; t += 16) if (det.feed(0.14 * (0.9 + 0.2 * ((t / 16) % 5) / 5), t, true, cal.speaking)) falseAfter++;
    expect(falseAfter).toBe(0);
    const user = new BargeDetector();
    let hit = false;
    for (let t = 0; t < 1000; t += 16) hit ||= user.feed(0.42, t, true, cal.speaking);
    expect(hit).toBe(true);
  });
  it("สะท้อนแรงเกินแยกเสียงผู้ใช้ไม่ได้ = off (ปิดแทรกด้วยเสียงตอน AI พูด) · เกณฑ์ไม่ต่ำกว่าค่าเดิมเสมอ", () => {
    const loud = new EchoCalibrator();
    feedEcho(loud, 0.35, CAL_MS + 200);
    expect(loud.state).toBe("off");
    const mild = new EchoCalibrator();
    feedEcho(mild, 0.03, CAL_MS + 200);
    expect(mild.state).toBe("default");
    expect(mild.speaking).toBeGreaterThanOrEqual(BARGE_RMS_SPEAKING);
    mild.reset();
    expect(mild.state).toBe("pending");
  });
});
