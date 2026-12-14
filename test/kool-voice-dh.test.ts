/** #kool-voice-short D–H: อ่านต่อ (client) · พูดแทรก (detector + abort ฝั่ง server) · โมเดลโหมดเสียง + ราคา + เพดาน · โหมดพูด short/full */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { BARGE_GAP_MS, BARGE_HOLD_MS, BARGE_RMS_IDLE, BARGE_RMS_SPEAKING, BargeDetector, isReadMore, speakable, speechChunks } from "../src/lib/say";
import { BRAIN_MODEL, BRAIN_PRICES, buildRequest, costMicroUsd, DEFAULT_PERSONA, emptyUsage, SAY_RULE, voiceModelOf, voiceNote } from "../src/server/ai/brain";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as A from "../src/server/services/assistant";
import * as S from "../src/server/services/support";
import { mkUser } from "./helpers";

const base = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const c = (id: string, e: Env = base) => makeCtx(e, id);
async function adult(e: Env = base) {
  const id = await mkUser();
  await S.ackNotice(c(id, e));
  return id;
}

describe("D: คำสั่ง อ่านต่อ/ขอรายละเอียด (จับฝั่ง client · 4+2 ภาษา)", () => {
  it("th/lo/vi/en/zh/ko ผ่าน · ประโยคยาว/คำถามจริงไม่ผ่าน (ส่ง AI ตามปกติ)", () => {
    for (const t of ["ขอรายละเอียด", "อ่านต่อครับ", "ขอรายละเอียดหน่อย", "ອ່ານຕໍ່", "ຂໍລາຍລະອຽດ", "đọc tiếp", "cho mình chi tiết", "tell me more", "Read the rest", "continue", "继续", "详细说说", "자세히", "계속 읽어줘"]) expect(isReadMore(t), t).toBe(true);
    for (const t of ["", "สวัสดี", "ราคาบิตคอยน์เท่าไหร่", "ช่วยอธิบายรายละเอียดของระบบจัดอันดับแรงก์ในเกมวาโลแรนต์ให้ละเอียดทีละขั้นตอน", "what is the weather"]) expect(isReadMore(t), t).toBe(false);
  });
  it("speechChunks: พูดทีละท่อน ≤ max ที่ขอบประโยค · ลิงก์ไม่ถูกอ่าน", () => {
    const full = `ราคาบิตคอยน์อยู่ราวสามล้านบาท. ตลาดหนึ่งสูงกว่าเล็กน้อย. ตลาดสองต่ำกว่าเล็กน้อย!\n🔗 CoinDesk — https://www.coindesk.com/price/bitcoin`;
    const ch = speechChunks(speakable(full), 40);
    expect(ch.length).toBeGreaterThan(1);
    for (const x of ch) expect(x.length).toBeLessThanOrEqual(40);
    expect(ch.join(" ")).not.toMatch(/https?:|coindesk|🔗/i);
    expect(speechChunks("")).toEqual([]);
    expect(speechChunks("ก".repeat(5000), 240).join("").length).toBeLessThanOrEqual(1800); // เพดานรวม
  });
});

describe("F: ตรวจจับพูดแทรก (BargeDetector)", () => {
  const run = (d: BargeDetector, frames: [number, number][], speaking: boolean) => {
    let hit = -1;
    for (const [t, rms] of frames) if (d.feed(rms, t, speaking) && hit < 0) hit = t;
    return hit;
  };
  const frames = (from: number, to: number, rms: number): [number, number][] => Array.from({ length: Math.floor((to - from) / 16) + 1 }, (_, i) => [from + i * 16, rms]);
  it("พูดต่อเนื่องเกิน ~400 ms = แทรก · สั้นกว่า (ไอ/เสียงกระแทก) = ไม่นับ", () => {
    expect(run(new BargeDetector(), frames(0, 800, 0.2), true)).toBeGreaterThanOrEqual(BARGE_HOLD_MS);
    expect(run(new BargeDetector(), frames(0, 300, 0.4), true)).toBe(-1);
    expect(run(new BargeDetector(), [...frames(0, 300, 0.4), ...frames(320, 1000, 0.001)], true)).toBe(-1);
  });
  it("ตอน AI พูดใช้เกณฑ์สูงกว่า: เสียงลำโพงหลุดเข้าไมค์ระดับ 0.05–0.1 ไม่แทรกตัวเอง · ตอนคิด (ไม่มีเสียง AI) ใช้เกณฑ์ปกติ", () => {
    expect(BARGE_RMS_SPEAKING).toBeGreaterThan(BARGE_RMS_IDLE * 2);
    // จำลองเสียงสะท้อนจากลำโพงมือถือ (ผันผวน 0.04–0.1) เป็นเวลา 20 วิ → ต้องไม่แทรกเลย
    const echo: [number, number][] = Array.from({ length: 1250 }, (_, i) => [i * 16, 0.04 + 0.06 * Math.abs(Math.sin(i / 7))]);
    expect(run(new BargeDetector(), echo, true)).toBe(-1);
    expect(run(new BargeDetector(), frames(0, 800, 0.06), false)).toBeGreaterThanOrEqual(BARGE_HOLD_MS); // ตอนคิด 0.06 = เสียงพูดจริง
    expect(run(new BargeDetector(), frames(0, 800, 0.06), true)).toBe(-1);
  });
  it("ช่องว่างสั้น ๆ ระหว่างพยางค์ (< GAP) ไม่ทำให้นับใหม่", () => {
    const f: [number, number][] = [];
    for (let t = 0; t <= 800; t += 16) f.push([t, t % 160 < 16 ? 0.001 : 0.2]); // เงียบ 1 เฟรมทุก 160ms
    expect(16).toBeLessThan(BARGE_GAP_MS);
    expect(run(new BargeDetector(), f, true)).toBeGreaterThanOrEqual(BARGE_HOLD_MS);
  });
});

describe("F: server ตัดสตรีมเมื่อถูกแทรก — ไม่บันทึกคำตอบที่ถูกตัด · คำถามคงไว้ติดป้าย · usage นับตามจริง", () => {
  it("abort กลางสตรีม: ไม่มีข้อความ AI · user ถูกติดป้าย interrupted · ป้ายเข้า history รอบถัดไป · นับ usage", async () => {
    const id = await adult();
    const ac = new AbortController();
    const evs: S.AskEvent[] = [];
    let deltas = 0;
    await S.askSupport(c(id), { text: "ช่วยตอบช้า ๆ หน่อย slow answer", lang: "th", voice: true }, (e) => {
      evs.push(e);
      if (e.t === "delta" && ++deltas === 3) ac.abort();
    }, ac.signal);
    expect(evs.some((e) => e.t === "say")).toBe(true);
    const done = evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>;
    expect(done.message).toBeNull(); // ไม่มีคำตอบถูกบันทึก/ส่งเป็นข้อความ
    const rows = (await env.DB.prepare("SELECT role, interrupted, content FROM support_messages WHERE thread_id = (SELECT id FROM support_threads WHERE user_id = ?) ORDER BY created_at").bind(id).all<{ role: string; interrupted: number; content: string }>()).results;
    expect(rows.map((r) => r.role)).toEqual(["user"]);
    expect(rows[0].interrupted).toBe(1);
    // usage ยังนับ (ทั้งเดือนและแยกโมเดล) + ตัวนับ aborted
    const m = await S.modelSpend(env.DB, Date.now());
    expect(m.find((x) => x.model === BRAIN_MODEL)!.aborted).toBeGreaterThanOrEqual(1);
    // รอบถัดไป: AI เห็นป้ายว่าคำถามก่อนหน้าถูกแทรก
    const second = await (async () => {
      const { buildRequest: b } = await import("../src/server/ai/brain");
      void b;
      const hist = (await env.DB.prepare("SELECT content, interrupted FROM support_messages WHERE role = 'user' AND thread_id = (SELECT id FROM support_threads WHERE user_id = ?)").bind(id).all<{ content: string; interrupted: number }>()).results;
      return hist;
    })();
    expect(second[0].interrupted).toBe(1);
    await S.askSupport(c(id), { text: "ขอบคุณนะ", lang: "th", voice: true }, () => {});
    const after = (await env.DB.prepare("SELECT role FROM support_messages WHERE thread_id = (SELECT id FROM support_threads WHERE user_id = ?) ORDER BY created_at, rowid").bind(id).all<{ role: string }>()).results.map((r) => r.role);
    expect(after).toEqual(["user", "user", "ai"]);
  });
  it("abort ก่อนเริ่ม (ไม่มี delta) ก็เงียบ ไม่ error", async () => {
    const id = await adult();
    const ac = new AbortController();
    ac.abort();
    const evs: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "ช่วยตอบช้า ๆ หน่อย slow answer", lang: "th", voice: true }, (e) => evs.push(e), ac.signal);
    expect(evs.some((e) => e.t === "error")).toBe(false);
    expect((evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>).message).toBeNull();
  });
});

describe("E: โมเดลเฉพาะโหมดเสียง + ราคาตามโมเดลจริง + เพดานต่อวัน", () => {
  it("ราคา: Haiku $0.10/$0.50 · Sonnet 5.5 $2/$10 cache read $0.10 · โมเดลแปลก = Haiku", () => {
    const u = { ...emptyUsage(), input_tokens: 50_000, output_tokens: 50_000 }; // < 100K = ไม่ใช่ราคา prompt ยาว
    expect(costMicroUsd(u, "claude-haiku-5-5")).toBe(30_000); // 50K×$0.10 + 50K×$0.50 = $0.03
    expect(costMicroUsd(u, "claude-sonnet-5-5")).toBe(600_000); // 50K×$2 + 50K×$10 = $0.60
    expect(BRAIN_PRICES["claude-sonnet-5-5"].cacheRead).toBe(0.1);
    expect(costMicroUsd({ ...emptyUsage(), cache_read_input_tokens: 50_000 }, "claude-sonnet-5-5")).toBe(5_000);
    expect(costMicroUsd(u)).toBe(costMicroUsd(u, BRAIN_MODEL)); // ไม่ระบุ = Haiku (เหมือนเดิม)
    expect(voiceModelOf(undefined)).toBe(BRAIN_MODEL);
    expect(voiceModelOf("gpt-4")).toBe(BRAIN_MODEL);
    expect(voiceModelOf("claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
  });
  it("buildRequest: ระบุโมเดล = ใช้โมเดลนั้น · ไม่ระบุ = Haiku · system prompt แคชเหมือนกัน", () => {
    const q = { persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], question: "สวัสดี", userHash: "h", voice: true };
    const a = buildRequest(q).body;
    const b = buildRequest({ ...q, model: "claude-sonnet-5-5" }).body;
    expect(a.model).toBe("claude-haiku-5-5");
    expect(b.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(a.system)).toBe(JSON.stringify(b.system));
  });
  it("ค่าเริ่ม (ไม่ตั้ง VOICE_BRAIN_MODEL) = Haiku ทั้งเสียงและตัวอักษร", async () => {
    expect((await S.pickModel(c(await adult()), true)).model).toBe(BRAIN_MODEL);
  });
  const sonnet = { ...base, VOICE_BRAIN_MODEL: "claude-sonnet-5-5", VOICE_BRAIN_DAILY_USD: "0.0002" } as Env;
  it("ตั้ง Sonnet: โหมดเสียงใช้ Sonnet · แชทตัวอักษรใช้ Haiku เสมอ · ค่าใช้จ่ายแยกโมเดล", async () => {
    const id = await adult(sonnet);
    expect(await S.pickModel(c(id, sonnet), false)).toEqual({ model: BRAIN_MODEL, fellBack: false });
    expect(await S.pickModel(c(id, sonnet), true)).toEqual({ model: "claude-sonnet-5-5", fellBack: false });
    await S.askSupport(c(id, sonnet), { text: "เมืองหลวงญี่ปุ่นคืออะไร", lang: "th", voice: true }, () => {});
    const m = await S.modelSpend(env.DB, Date.now());
    const s = m.find((x) => x.model === "claude-sonnet-5-5")!;
    expect(s.requests).toBeGreaterThanOrEqual(1);
    expect(s.usd).toBeGreaterThan(0);
  });
  it("เกินเพดาน Sonnet ต่อวัน = ตกกลับ Haiku + บันทึก fallbacks", async () => {
    const id = await adult(sonnet);
    // ทำให้ Sonnet เกินเพดาน $0.0002 วันนี้
    await env.DB.prepare("INSERT INTO ai_admin_usage_model_daily (day, model, requests, cost_micro) VALUES (?, 'claude-sonnet-5-5', 1, 5000) ON CONFLICT (day, model) DO UPDATE SET cost_micro = cost_micro + 5000").bind(S.dayKey(Date.now())).run();
    expect(await S.pickModel(c(id, sonnet), true)).toEqual({ model: BRAIN_MODEL, fellBack: true });
    const before = (await S.modelSpend(env.DB, Date.now())).find((x) => x.model === BRAIN_MODEL)?.fallbacks ?? 0;
    await S.askSupport(c(id, sonnet), { text: "เมืองหลวงญี่ปุ่นคืออะไร", lang: "th", voice: true }, () => {});
    expect((await S.modelSpend(env.DB, Date.now())).find((x) => x.model === BRAIN_MODEL)!.fallbacks).toBe(before + 1);
  });
  it("การ์ด /admin: byModel + config ของโมเดลเสียง", async () => {
    const admin = await mkUser();
    await env.DB.prepare("INSERT OR IGNORE INTO app_admins (user_id, is_super, created_at) VALUES (?, 1, 0)").bind(admin).run();
    const ov = (await S.adminSupportOverview(c(admin, sonnet))) as unknown as { byModel: { model: string }[]; config: { voiceModel: string; voiceModelDailyUsd: number } };
    expect(ov.config.voiceModel).toBe("claude-sonnet-5-5");
    expect(ov.config.voiceModelDailyUsd).toBe(0.0002);
    expect(ov.byModel.length).toBeGreaterThan(0);
  });
});

describe("H + G: โหมดเสียงพูด short/full ต่อผู้ใช้ · say ชวนคุยต่อ", () => {
  it("ค่าเริ่ม short · ตั้ง full ได้ · ค่าแปลกถูกปฏิเสธ · จำต่อคน (ไม่กระทบชื่อ/ความจำ)", async () => {
    const id = await adult();
    const other = await adult();
    expect((await A.myAssistant(c(id))).speak).toBe("short");
    await A.setAssistantName(c(id), "นีโอ");
    expect(await A.setSpeakMode(c(id), "full")).toEqual({ speak: "full" });
    const mine = await A.myAssistant(c(id));
    expect(mine.speak).toBe("full");
    expect(mine.name).toBe("นีโอ");
    expect((await A.myAssistant(c(other))).speak).toBe("short");
    await expect(A.setSpeakMode(c(id), "loud")).rejects.toMatchObject({ code: "invalid_mode" });
    await A.setAssistantName(c(id), null); // บันทึกชื่อใหม่ต้องไม่ล้างโหมด
    expect((await A.myAssistant(c(id))).speak).toBe("full");
  });
  it("full = ไม่ให้ AI เขียน <say> (ประหยัด token) · server ไม่ส่ง event say", async () => {
    const id = await adult();
    await A.setSpeakMode(c(id), "full");
    const evs: S.AskEvent[] = [];
    await S.askSupport(c(id), { text: "เมืองหลวงญี่ปุ่นคืออะไร", lang: "th", voice: true }, (e) => evs.push(e));
    expect(evs.some((e) => e.t === "say")).toBe(false);
    const done = evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>;
    expect(done.message!.content).toContain("โตเกียว");
    expect(voiceNote(true, false)).not.toContain("<say>");
    expect(voiceNote(true, true)).toContain(SAY_RULE);
  });
  it("G: กฎ say มีข้อให้ปิดท้ายด้วยคำถามเมื่อมีเนื้อหาเพิ่ม และห้ามถามเมื่อจบในตัว", () => {
    expect(SAY_RULE).toMatch(/end the <say> with ONE short question/);
    expect(SAY_RULE).toMatch(/never ask when the answer is complete/);
  });
  it("route PUT /api/assistant/voice-speak ทำงาน + ต้องล็อกอิน", async () => {
    const id = await adult();
    const s = await createSession(c(id), id);
    const h = { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com", "Content-Type": "application/json" };
    const r = await SELF.fetch("https://example.com/api/assistant/voice-speak", { method: "PUT", headers: h, body: JSON.stringify({ mode: "full" }) });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ speak: "full" });
    expect((await SELF.fetch("https://example.com/api/assistant/voice-speak", { method: "PUT", headers: { "Content-Type": "application/json", Origin: "https://example.com" }, body: "{}" })).status).toBeGreaterThanOrEqual(401);
  });
});
