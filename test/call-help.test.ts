/** #kool-fix-calls (issue #250 ขั้น 1): ชุดความรู้สายเข้าไม่ดัง — ตรงต้นทาง · ใส่เฉพาะที่เกี่ยว · ยี่ห้อถูก · ส่งแอดมินเมื่อทำแล้วไม่หาย (ไม่เรียก AI จริง) */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CALLS, OFF_TOPIC } from "../eval/calls";
import { CASES } from "../eval/cases";
import { LAO_VOICE, PAIRS } from "../eval/pairs";
import android from "../src/server/ai/call-help/android.json?raw";
import huawei from "../src/server/ai/call-help/huawei.json?raw";
import index from "../src/server/ai/call-help/index.json?raw";
import oppo from "../src/server/ai/call-help/oppo.json?raw";
import samsung from "../src/server/ai/call-help/samsung.json?raw";
import source from "../src/server/ai/call-help/source.json";
import vivo from "../src/server/ai/call-help/vivo.json?raw";
import xiaomi from "../src/server/ai/call-help/xiaomi.json?raw";
import { buildRequest, DEFAULT_PERSONA, estimateTokens } from "../src/server/ai/brain";
import { firstSentences, speakable } from "../src/lib/say";
import { askBrandText, BRANDS, brandChoices, callHelp, helpSections, instantHelp, isCallRingQuestion, phoneOf, settleSteps } from "../src/server/ai/call-help";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import { mkUser } from "./helpers";

const LANGS = ["th", "en", "lo", "vi", "zh-Hans", "ko"];
const steps = (q: string, lang = "th", history: Parameters<typeof callHelp>[1] = []) => {
  const h = callHelp(q, history, lang);
  if (h?.kind !== "steps") throw new Error(`${q} → ${h?.kind ?? "null"}`);
  return h;
};

describe("ข้อความต้นทาง (arena-superapp)", () => {
  it("ทุกไฟล์ตรงกับต้นทางแบบไบต์ต่อไบต์ (git blob sha ใน source.json)", async () => {
    const files: Record<string, string> = { "android.json": android, "huawei.json": huawei, "index.json": index, "oppo.json": oppo, "samsung.json": samsung, "vivo.json": vivo, "xiaomi.json": xiaomi };
    expect(Object.keys(source.blobs).sort()).toEqual(Object.keys(files).sort());
    for (const [name, sha] of Object.entries(source.blobs)) {
      const body = new TextEncoder().encode(files[name]);
      const head = new TextEncoder().encode(`blob ${body.length}\0`);
      const all = new Uint8Array(head.length + body.length);
      all.set(head);
      all.set(body, head.length);
      const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((b) => b.toString(16).padStart(2, "0")).join("");
      expect(hex, name).toBe(sha);
    }
  });
  it("ครบ 6 ยี่ห้อ × 6 ภาษา × 4 ข้อ · ไม่เหลือ {app}", () => {
    expect(BRANDS).toHaveLength(6);
    for (const b of BRANDS) for (const l of LANGS) {
      const x = helpSections(b, l);
      expect(x).toHaveLength(4);
      for (const s of x) expect(s.title && s.body && !`${s.title}${s.body}`.includes("{app}"), `${b} ${l}`).toBe(true);
    }
  });
});

describe("จับคำถาม", () => {
  it.each([
    "สายไม่เข้า", "สายเข้าไม่ดัง", "โทรมาไม่ดัง", "โทมาไม่ดัง", "ปิดจอแล้วไม่มีสาย", "ตั้งแบตตรงไหน", "ตั้งค่าแบตที่ไหน", "เพื่อนโทรมาแล้วไม่เด้ง", "มีคนโทรเข้าแต่เครื่องเงียบ",
    "สายเข่าไม่ด่าง", "ซายเข้าไม่ดัง", "ล็อกจอแล้วโทรไม่ดัง", "โทรศัพท์ไม่ดังเวลาแฟนโทรมา", "เปิดเริ่มอัตโนมัติยังไง", "โทมาบ่ดัง", "สายบ่เข้า", "เสียงเรียกเข้าไม่ดัง",
    "ສາຍເຂົ້າບໍ່ດັງ", "ໂທມາບໍ່ດັງ", "ປິດຈໍແລ້ວບໍ່ມີສາຍເຂົ້າ", "ຕັ້ງຄ່າແບັດຢູ່ໃສ", "ສາຍບໍ່ເຂົ້າ",
    "calls don't ring", "My phone doesn't ring when someone calls", "I miss calls when the screen is locked", "where is the battery setting", "incoming calls don't show on my lock screen",
    "来电不响", "锁屏后收不到来电", "전화가 와도 안 울려요", "cuộc gọi đến không đổ chuông", "tắt màn hình không có cuộc gọi",
  ])("เกี่ยว: %s", (q) => expect(isCallRingQuestion(q)).toBe(true));
  it.each([
    "สวัสดี", "ทำไมแบตมือถือซัมซุงหมดไวจัง", "นาฬิกาปลุกมือถือไม่ดัง ทำไงดี", "ระหว่างคุยเสียงเพื่อนไม่ดัง", "โทรออกไม่ได้", "ลำโพงโทรศัพท์ไม่ดัง", "ไมค์ไม่ดังตอนโทร", "เปลี่ยนรูปโปรไฟล์ยังไง",
    "ซัมซุงกับไอโฟนอันไหนดี", "เมืองหลวงของญี่ปุ่นคืออะไร", "สายการบินไหนถูกสุด", "เพิ่มเพื่อนยังไง", "โทรทัศน์ไม่มีเสียง", "ราคาทองวันนี้",
    "How do I call my friend?", "my alarm doesn't ring", "best battery for a car", "ສະບາຍດີ", "ເພີ່ມໝູ່ແນວໃດ", "你好", "안녕하세요", "Xin chào",
  ])("ไม่เกี่ยว: %s", (q) => {
    expect(isCallRingQuestion(q)).toBe(false);
    expect(callHelp(q, [], "th")).toBeNull();
  });
  it("ยี่ห้อ: ชื่ออังกฤษ ไทย ลาว จีน เกาหลี · คำหลังสุดชนะ · ยี่ห้ออื่น = android", () => {
    for (const [q, p] of [["Galaxy A54", "samsung"], ["ซัมซุง", "samsung"], ["ຊຳຊຸງ", "samsung"], ["三星", "samsung"], ["삼성", "samsung"], ["POCO X6", "xiaomi"], ["เสี่ยวหมี่", "xiaomi"], ["เรียลมี", "oppo"], ["ออปโป้", "oppo"], ["iQOO", "vivo"], ["วีโว่", "vivo"], ["หัวเว่ย", "huawei"], ["华为", "huawei"], ["Infinix", "android"], ["Pixel 8", "android"], ["ไอโฟน", "iphone"], ["ไม่ใช่ซัมซุง เป็นวีโว่", "vivo"]]) expect(phoneOf(q), q).toBe(p);
    expect(phoneOf("โทรมาไม่ดัง")).toBeNull();
  });
});

describe("ชุดความรู้ต่อคำถาม", () => {
  it("ใส่เฉพาะยี่ห้อที่รู้ · เมนู Samsung ไม่ปนยี่ห้ออื่น · มีลิงก์และวิธีทดสอบ", () => {
    for (const [q, b] of [["ซัมซุงสายเข้าไม่ดัง", "samsung"], ["เสี่ยวหมี่สายเข้าไม่ดัง", "xiaomi"], ["oppo สายเข้าไม่ดัง", "oppo"], ["vivo สายเข้าไม่ดัง", "vivo"], ["huawei สายเข้าไม่ดัง", "huawei"], ["infinix สายเข้าไม่ดัง", "android"]]) for (const l of LANGS) {
      const h = steps(q, l);
      expect(h.brand).toBe(b);
      for (const s of helpSections(h.brand, l)) expect(h.block).toContain(s.body);
      for (const o of BRANDS) if (o !== b) {
        expect(h.block).not.toContain(helpSections(o, l)[0].body);
        expect(h.block).not.toContain(`/help/calls/${o}`);
      }
      expect(h.block).toContain(`https://app.aaiixz.com/help/calls/${b}?lang=${l === "zh-Hans" ? "zh" : l}`);
    }
    expect(steps("ซัมซุงสายเข้าไม่ดัง").block).toContain("ทดสอบสายเข้า");
  });
  it("ไม่รู้ยี่ห้อ = ให้ถามกลับ ไม่มีเมนู · ตอบยี่ห้อ/ไม่รู้ รอบถัดไป = ได้วิธี", () => {
    const ask = callHelp("โทรมาไม่ดัง", [], "th");
    expect(ask?.kind).toBe("ask");
    expect(ask && "block" in ask && ask.block).not.toContain("→");
    const h = [{ role: "user" as const, content: "โทรมาไม่ดัง" }, { role: "assistant" as const, content: "ใช้โทรศัพท์ยี่ห้ออะไรครับ" }];
    expect(steps("เสี่ยวหมี่", "th", h).brand).toBe("xiaomi");
    expect(steps("ไม่รู้เหมือนกัน", "th", h).brand).toBe("android");
    expect(callHelp("เมืองหลวงของญี่ปุ่นคืออะไร", h, "th")).toBeNull();
    expect(callHelp("ไอโฟน", h, "th")?.kind).toBe("iphone");
  });
  it("จำยี่ห้อที่บอกไว้ก่อนหน้า · ถามต่อเรื่องเมนู = ได้วิธีเดิม · เปลี่ยนเรื่อง = ไม่ใส่", () => {
    const h = [{ role: "user" as const, content: "vivo สายเข้าไม่ดัง" }, { role: "assistant" as const, content: "…\nhttps://app.aaiixz.com/help/calls/vivo?lang=th" }];
    expect(steps("ข้อ 2 หาไม่เจอ", "th", h).brand).toBe("vivo");
    expect(callHelp("ขอบคุณ", h, "th")).toBeNull();
    expect(callHelp("เล่าเรื่องตลกหน่อย", h, "th")).toBeNull();
  });
  it("ทำแล้วยังไม่ดัง 1 รอบ = ส่งแอดมิน · ยังไม่ได้ทำ/เปลี่ยนเครื่อง = ไม่ส่ง", () => {
    const h = [{ role: "user" as const, content: "vivo สายเข้าไม่ดัง" }, { role: "assistant" as const, content: "…/help/calls/vivo?lang=th" }];
    for (const q of ["ทำแล้วยังไม่ดัง", "ตั้งครบแล้วก็ไม่ดังเหมือนเดิม", "ยังเงียบอยู่เลย", "still doesn't ring", "ຍັງບໍ່ດັງ", "还是不响", "vẫn không kêu"]) expect(callHelp(q, h, "th")?.kind, q).toBe("handoff");
    expect(callHelp("ยังไม่ได้ทำเลย ตั้งค่าตรงไหน", h, "th")?.kind).toBe("steps");
    expect(steps("อีกเครื่องเป็นซัมซุง ยังไม่ดัง", "th", h).brand).toBe("samsung");
    expect(callHelp("สายเข้ายังไม่ดัง", [], "th")?.kind).toBe("ask"); // ยังไม่เคยได้วิธี
  });
  it("token: ชุดที่ใส่ ≤ 1,900 (ประมาณแบบเผื่อ) · คำถามไม่เกี่ยวเท่าเดิม · system ที่ cache ไม่เปลี่ยน", () => {
    let max = 0;
    for (const b of BRANDS) for (const l of LANGS) max = Math.max(max, estimateTokens(steps(`${b === "android" ? "infinix" : b} สายเข้าไม่ดัง`, l).block));
    expect(max).toBeLessThanOrEqual(1900);
    const base = { persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], userHash: "x" };
    const off = buildRequest({ ...base, question: "สวัสดี", callHelp: undefined });
    const on = buildRequest({ ...base, question: "สวัสดี", callHelp: steps("ซัมซุงสายเข้าไม่ดัง").block });
    expect(on.body.system).toEqual(off.body.system);
    expect(JSON.stringify(off.body.messages)).not.toContain("call_help");
    expect(JSON.stringify(on.body.messages.at(-1))).toContain("call_help");
  });
});

describe("ตัวกันท้าย (settleSteps): AI พลาด = ข้อความต้นทางของยี่ห้อนั้น", () => {
  const good = "ตั้งค่า → แอป → AaiixZ → แบตเตอรี่";
  it("ตอบถูก = ไม่แตะ · ลืมลิงก์หรือลิงก์ไม่ครบ = เติม", () => {
    const h = steps("ซัมซุงสายเข้าไม่ดัง");
    expect(settleSteps(h, "th", { emotion: "neutral", text: `${good}\n${h.link}` })).toEqual({ text: `${good}\n${h.link}`, replaced: false });
    expect(settleSteps(h, "th", { emotion: "neutral", text: good })).toEqual({ text: `${good}\n\n${h.link}`, replaced: false });
    expect(settleSteps(h, "th", { emotion: "neutral", text: `${good} https://app.aaiixz.com/help/calls` }).text).toBe(`${good}\n\n${h.link}`);
  });
  it("ไม่เข้าใจ/ไม่มีเมนู/ส่งแอดมิน/ผิดภาษา = แทนทั้งก้อน · ครบ 6 ภาษา", () => {
    for (const lang of ["th", "lo", "en", "vi", "ko", "zh-Hans"]) {
      const h = steps("xiaomi สายเข้าไม่ดัง", lang);
      const r = settleSteps(h, lang, { emotion: "confused", text: "?" });
      expect(r).toEqual({ text: h.verified, replaced: true });
      expect(h.verified).toContain(helpSections("xiaomi", lang)[0].body);
      expect(h.verified.endsWith(h.link)).toBe(true);
      expect(h.verified).not.toContain("{app}");
      expect(settleSteps(h, lang, { emotion: "neutral", text: h.verified }).replaced, lang).toBe(false);
    }
    const th = steps("ซัมซุงสายเข้าไม่ดัง");
    expect(settleSteps(th, "th", { emotion: "neutral", text: "ใช้รุ่นไหนครับ" }).replaced).toBe(true);
    expect(settleSteps(th, "th", { emotion: "neutral", text: good, handoff: true }).replaced).toBe(true);
    expect(settleSteps(steps("huawei calls do not ring", "en"), "en", { emotion: "neutral", text: good }).replaced).toBe(true);
  });
});

describe("ชุด eval", () => {
  it("ข้อ eval เดิม (ทั่วไป/ถอดเสียง/ลาว) ไม่ได้ชุดความรู้เพิ่ม = prompt เหมือนเดิมทุกตัวอักษร", () => {
    for (const c of [...CASES, ...PAIRS, ...LAO_VOICE]) expect(callHelp(c.q, [], c.lang), c.id).toBeNull();
  });
  it("≥ 12 ข้อ · 5 ยี่ห้อ + ไม่รู้ยี่ห้อ · ไทย/ลาว/อังกฤษ · ข้อไม่เกี่ยวไม่ใส่ชุดความรู้ ข้อที่เหลือใส่", () => {
    expect(CALLS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(CALLS.map((c) => c.id)).size).toBe(CALLS.length);
    expect(new Set(CALLS.map((c) => c.lang))).toEqual(new Set(["th", "lo", "en"]));
    const kinds = CALLS.map((c) => ({ id: c.id, h: callHelp(c.q, c.history ?? [], c.lang) }));
    for (const { id, h } of kinds) expect(h === null, id).toBe(OFF_TOPIC.includes(id));
    const brands = new Set(kinds.flatMap(({ h }) => (h?.kind === "steps" ? [h.brand] : [])));
    for (const b of BRANDS) expect(brands.has(b), b).toBe(true);
    expect(kinds.filter(({ h }) => h?.kind === "ask").length).toBeGreaterThanOrEqual(2);
    // เมนูที่ข้อ eval ต้องมี/ห้ามมี ตรงกับต้นทางจริง
    for (const c of CALLS) {
      const h = callHelp(c.q, c.history ?? [], c.lang);
      if (h?.kind === "steps") for (const r of c.must ?? []) expect(r.test(h.block), `${c.id} ${r}`).toBe(true);
    }
  });
});

describe("askSupport", () => {
  const mEnv = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
  const ask = async (id: string, text: string) => {
    const evs: S.AskEvent[] = [];
    await S.askSupport(makeCtx(mEnv, id), { text, lang: "th" }, (e) => evs.push(e));
    return evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>;
  };
  it("คำตอบมีลิงก์ยี่ห้อเสมอ · ทำแล้วยังไม่ดัง = เข้าคิวแอดมิน", async () => {
    const id = await mkUser();
    await S.ackNotice(makeCtx(mEnv, id));
    const a = await ask(id, "vivo สายเข้าไม่ดัง");
    expect(a.message!.content).toContain("https://app.aaiixz.com/help/calls/vivo?lang=th");
    expect(a.handoff).toBeNull();
    const b = await ask(id, "ทำแล้วยังไม่ดัง");
    expect(b.handoff).toBe("nomatch");
    expect(b.message!.content).toContain("แอดมิน");
  });
});

describe("#calls-instant (issue #253): ตอบจากคู่มือโดยไม่เรียก AI", () => {
  const LANGS = ["th", "lo", "en", "vi", "zh-Hans", "ko"];
  type H = Parameters<typeof callHelp>[1];
  const quick = (q: string, lang = "th", h: H = []) => instantHelp(callHelp(q, h, lang), q, h, lang);
  it.each([
    ["vivo สายเข้าไม่ดัง", "th", "vivo"], ["ใช้ซัมซุงอยู่ เพื่อนโทรมาแล้วเครื่องไม่ดังเลย", "th", "samsung"], ["redmi ปิดจอแล้วไม่มีสายเข้า", "th", "xiaomi"], ["มือถือออปโป้ ตั้งแบตตรงไหนให้สายเข้าดัง", "th", "oppo"],
    ["ใช้ infinix สายไม่เข้า", "th", "android"], ["ซำซุง สายเข่าไม่ด่าง ปิดจ่อแล้วเงียบ", "th", "samsung"], ["ໃຊ້ຊຳຊຸງ ໂທມາບໍ່ດັງ", "lo", "samsung"], ["วีโว่ โทมาบ่ดัง เฮ็ดแนวใด๋", "lo", "vivo"],
    ["My Huawei doesn't ring when someone calls and the screen is off", "en", null], ["Huawei calls don't ring", "en", "huawei"], ["小米来电不响", "zh-Hans", "xiaomi"], ["삼성 전화가 와도 안 울려요", "ko", "samsung"], ["Samsung cuộc gọi đến không đổ chuông", "vi", "samsung"],
  ])("รู้ยี่ห้อ: %s", (q, lang, brand) => {
    const r = quick(q, lang);
    expect(r?.kind === "steps" ? r.brand : null).toBe(brand);
    if (r?.kind === "steps") expect(r.text).toContain(`/help/calls/${brand}?lang=`);
  });
  it.each([["โทรมาไม่ดัง", "th"], ["ປິດຈໍແລ້ວບໍ່ມີສາຍເຂົ້າ", "lo"], ["incoming calls don't show on my lock screen", "en"], ["来电不响", "zh-Hans"], ["전화가 와도 안 울려요", "ko"], ["cuộc gọi đến không đổ chuông", "vi"]])("ไม่รู้ยี่ห้อ = ถามเอง 1 ครั้ง: %s", (q, lang) => {
    expect(quick(q, lang)).toEqual({ kind: "ask", text: askBrandText(lang) });
    const h: H = [{ role: "user", content: q }, { role: "assistant", content: askBrandText(lang) }];
    expect(quick(q, lang, h)).toBeNull(); // ถามไปแล้ว ไม่ถามซ้ำ
    // ทุกปุ่มใช้ได้จริง: ยี่ห้อ Android = ได้วิธีของยี่ห้อนั้น · iPhone = ไป AI (ไม่มีคู่มือที่ตรวจแล้ว)
    const got = brandChoices(askBrandText(lang))!.map((b) => { const r = quick(b, lang, h); return r?.kind === "steps" ? r.brand : null; });
    expect(got).toEqual([...BRANDS, null]);
  });
  it.each([
    "vivo สายเข้าไม่ดัง แล้วก็เปลี่ยนชื่อยังไง", "oppo สายไม่เข้า ลบบัญชีตรงไหน", "vivo ทำตามแล้วสายยังไม่ดัง", "ซัมซุง ลองตั้งแบตแล้ว สายเข้าไม่ดัง", "สายเข้าไลน์ไม่ดัง oppo", "ซัมซุงสายเข้าไม่ดังแต่ไอโฟนดัง", "ใช้ซัมซุงกับออปโป้ สายเข้าไม่ดัง",
    "ไอโฟนสายเข้าไม่ดัง", "ต่อหูฟังแล้วสายเข้าไม่ดัง vivo", "ข้อความไม่เด้ง สายเข้าไม่ดัง", "ซัมซุงตั้งแบตตรงไหน", "ไม่แน่ใจว่ายี่ห้ออะไร สายเข้าไม่ดัง", "vivo สายเข้าไม่ดังทำไง? ส่งรูปได้ไหม?", "samsung calls don't ring and I can't log in",
    `vivo สายเข้าไม่ดัง ${"รบกวนช่วยหน่อย ".repeat(8)}`,
  ])("หลายเรื่อง/ทำแล้ว/ไม่แน่ใจ = ทางเดิม: %s", (q) => expect(quick(q)).toBeNull());
  it("คำถามเดิมทั้งชุดไม่เข้าทางลัดผิด", () => {
    for (const c of [...CASES, ...PAIRS, ...LAO_VOICE, ...CALLS.filter((x) => OFF_TOPIC.includes(x.id))]) expect(quick(c.q, c.lang), c.id).toBeNull();
  });
  it("ต่อเนื่อง: เพิ่งได้วิธีแล้วถามต่อ = AI · คำถามก่อนหน้ามีหลายเรื่อง แล้วตอบยี่ห้อ = AI", () => {
    const had: H = [{ role: "user", content: "vivo สายเข้าไม่ดัง" }, { role: "assistant", content: "…/help/calls/vivo?lang=th" }];
    expect(quick("ข้อ 2 หาไม่เจอ", "th", had)).toBeNull();
    expect(quick("สายเข้าไม่ดัง vivo", "th", had)).toBeNull();
    expect(quick("vivo", "th", [{ role: "user", content: "สายเข้าไม่ดัง แล้วก็เปลี่ยนรหัสยังไง" }, { role: "assistant", content: "ใช้ยี่ห้ออะไรครับ" }])).toBeNull();
    expect(quick("vivo", "th", [{ role: "user", content: "สวัสดี" }, { role: "assistant", content: "สวัสดีครับ" }])).toBeNull();
  });
  it("ข้อความในแชทไม่พูดถึงปุ่มด้านล่าง (OPPO · Android อื่น) ครบ 6 ภาษา · ต้นทางไม่ถูกแก้", () => {
    const button = /ปุ่มด้านล่าง|ປຸ່ມດ້ານລຸ່ມ|button below|nút bên dưới|下面的按钮|아래 버튼/;
    const link = /ลิงก์ด้านล่าง|ລິ້ງດ້ານລຸ່ມ|link below|liên kết bên dưới|下面的链接|아래 링크[를가]/;
    for (const lang of LANGS)
      for (const b of BRANDS) {
        const h = callHelp(b === "android" ? "infinix สายเข้าไม่ดัง" : `${b} สายเข้าไม่ดัง`, [], lang);
        const text = h?.kind === "steps" ? h.verified : "";
        expect(text.length, `${lang} ${b}`).toBeGreaterThan(100);
        expect(text).not.toMatch(button);
        if (b === "oppo" || b === "android") {
          expect(text, `${lang} ${b}`).toMatch(link);
          expect(helpSections(b, lang)[0].body).toMatch(button);
        }
        expect(firstSentences(speakable(text)).length, `เสียง ${lang} ${b}`).toBeGreaterThan(10);
      }
  });
  it("askSupport: ไม่เรียก AI ไม่ใช้โควตา · ได้แม้ปิด AI · มีปุ่มยี่ห้อ · นับครั้งในตัวนับเดิม", async () => {
    for (const on of ["1", "0"]) {
      await env.DB.prepare("DELETE FROM ai_admin_usage_model_daily").run();
      const before = await env.DB.prepare("SELECT coalesce(sum(requests), 0) AS n FROM ai_admin_usage_monthly").first<{ n: number }>();
      const id = await mkUser();
      const ctx = makeCtx({ ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: on } as Env, id);
      await S.ackNotice(ctx);
      const ask = async (text: string, lang: string, voice = false) => {
        const evs: S.AskEvent[] = [];
        await S.askSupport(ctx, { text, lang, voice }, (e) => evs.push(e));
        return evs.find((e) => e.t === "done") as Extract<S.AskEvent, { t: "done" }>;
      };
      const a = await ask("ໂທມາບໍ່ດັງ", "lo");
      expect(a.message).toMatchObject({ source: "guide", content: askBrandText("lo") });
      expect(a.message!.choices).toHaveLength(7);
      const b = await ask("OPPO · realme", "lo", true);
      expect(b.message).toMatchObject({ source: "guide", choices: undefined });
      expect(b.message!.content).toContain("/help/calls/oppo?lang=lo");
      expect([a.handoff, b.handoff]).toEqual([null, null]);
      const rows = (await env.DB.prepare("SELECT model, requests, cost_micro FROM ai_admin_usage_model_daily ORDER BY model").all()).results;
      expect(rows).toEqual([{ model: "call-guide:ask", requests: 1, cost_micro: 0 }, { model: "call-guide:steps", requests: 1, cost_micro: 0 }]);
      expect(await env.DB.prepare("SELECT coalesce(sum(requests), 0) AS n FROM ai_admin_usage_monthly").first()).toEqual(before);
    }
  });
});
