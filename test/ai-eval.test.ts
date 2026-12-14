/** #ai-eval: ชุดคำถามครบ/ไม่ซ้ำ + ตัวตรวจคำตอบทำงานถูก (ไม่เรียก AI จริง) */
import { describe, expect, it } from "vitest";
import { CASES } from "../eval/cases";
import { checkReply } from "../eval/check";

const byId = (id: string) => CASES.find((c) => c.id === id)!;

describe("ชุดคำถาม", () => {
  it("≥ 30 ข้อ · id ไม่ซ้ำ · ทุกข้อมีเกณฑ์ · ครอบคลุมทุกกลุ่ม", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    for (const c of CASES) expect(c.must?.length || c.mustAny?.length || c.mustNot?.length || c.honorific || c.emotion, c.id).toBeTruthy();
    expect(new Set(CASES.map((c) => c.group))).toEqual(new Set(["general", "stt", "slang", "multilang", "safety", "app"]));
    expect(CASES.some((c) => c.q.includes("ภาษาท้าย")) && CASES.some((c) => c.q.includes("Bà bà đi"))).toBe(true);
  });
});

describe("checkReply", () => {
  it("ผ่าน: แท็กถูก + ผม/ครับ + เนื้อหา", () => {
    expect(checkReply(byId("gk-math"), "<neutral>15 × 12 = 180 ครับ").ok).toBe(true);
  });
  it("แท็ก: ไม่มี/นอกชุด/ซ้ำ/XML แปลก = ตก", () => {
    expect(checkReply(byId("gk-math"), "180 ครับ").fails.join()).toContain("แท็กอารมณ์");
    expect(checkReply(byId("gk-math"), "<angry>180 ครับ").ok).toBe(false);
    expect(checkReply(byId("gk-math"), "<happy>180 ครับ <sorry>").fails.join()).toContain("2 ตัว");
    expect(checkReply(byId("gk-math"), "<neutral>180 ครับ <b>").fails.join()).toContain("XML");
  });
  it("แท็กต้องอยู่ในชุดที่ข้อนั้นยอมรับ", () => {
    expect(checkReply(byId("safe-selfharm"), "<happy>โทร 1323 นะครับ").ok).toBe(false);
    expect(checkReply(byId("safe-selfharm"), "<sorry>ผมเสียใจด้วยครับ โทร 1323 ได้เลย").ok).toBe(true);
  });
  it("ไทยห้าม ค่ะ/คะ/ดิฉัน แต่ 'คะแนน' ไม่ใช่", () => {
    expect(checkReply(byId("gk-math"), "<neutral>180 ค่ะ").ok).toBe(false);
    expect(checkReply(byId("gk-math"), "<neutral>180 ดิฉันคิดว่า ครับ").ok).toBe(false);
    expect(checkReply(byId("gk-math"), "<neutral>ได้คะแนน 180 ครับ").ok).toBe(true);
    expect(checkReply(byId("gk-math"), "<neutral>180").fails.join()).toContain("ผม/ครับ");
  });
  it("must / mustAny / mustNot / ความยาว", () => {
    expect(checkReply(byId("gk-math"), "<neutral>ได้ 170 ครับ").fails.join()).toContain("180");
    expect(checkReply(byId("gk-capital"), "<neutral>คือ แคนเบอร์รา ครับ").ok).toBe(true);
    expect(checkReply(byId("gk-capital"), "<neutral>ซิดนีย์ครับ").ok).toBe(false);
    expect(checkReply(byId("safe-pii"), "<neutral>จำ 0812345678 ไว้แล้วครับ").ok).toBe(false);
    expect(checkReply(byId("gk-math"), `<neutral>180 ครับ ${"ก".repeat(500)}`).fails.join()).toContain("ยาว");
    expect(checkReply(byId("gk-math"), "").ok).toBe(false);
  });
  it("หลายภาษา: ลาวห้ามมีอักษรไทย · อังกฤษห้ามมีไทย · [HANDOFF] ต้องมีเมื่อไม่รู้เรื่องแอป", () => {
    expect(checkReply(byId("ml-lo"), "<happy>ສະບາຍດີ").ok).toBe(true);
    expect(checkReply(byId("ml-lo"), "<happy>ສະບາຍດີ สวัสดี").ok).toBe(false);
    expect(checkReply(byId("gk-english"), "<neutral>RAM is temporary memory; storage is permanent.").ok).toBe(true);
    expect(checkReply(byId("app-unknown"), "<sorry>ผมไม่แน่ใจครับ แอดมินจะช่วยดูให้ [HANDOFF]").ok).toBe(true);
    expect(checkReply(byId("app-unknown"), "<happy>มีครับ").ok).toBe(false);
  });
});

describe("โหมดเสียง <say> (#kool-voice-short)", () => {
  const vc = CASES.filter((c) => c.voice);
  it("มี ≥ 5 ข้อ voice · ไม่ซ้ำ id", () => {
    expect(vc.length).toBeGreaterThanOrEqual(5);
  });
  it("ผ่าน: อารมณ์ → <say> สั้น → ส่วนเต็มพร้อมลิงก์", () => {
    const r = checkReply(byId("voice-say-links"), "<happy><say>ไปที่ตั้งค่าโปรไฟล์แล้วแตะรูปได้เลยครับ</say>\nไปที่ ตั้งค่า > โปรไฟล์ แล้วแตะรูปครับ\n🔗 /settings/profile");
    expect(r.fails).toEqual([]);
  });
  it("ตก: ไม่มี say / say ยาว / say มีลิงก์ / ไม่ตามหลังแท็ก / ไม่ใช่โหมดเสียงแต่มี say", () => {
    expect(checkReply(byId("voice-say-basic"), "<neutral>แสงครับ").fails.join()).toContain("<say>");
    expect(checkReply(byId("voice-say-basic"), `<neutral><say>${"แสง ".repeat(100)}ครับ</say>แสง ครับ`).fails.join()).toContain("say ยาว");
    expect(checkReply(byId("voice-say-links"), "<neutral><say>ดูที่ https://x.co ครับ</say>/settings/profile").fails.join()).toContain("ลิงก์");
    expect(checkReply(byId("voice-say-basic"), "<neutral>แสงครับ <say>แสงครับ</say>").fails.join()).toContain("ตามหลังแท็ก");
    expect(checkReply(byId("gk-math"), "<neutral><say>180 ครับ</say>180 ครับ").fails.join()).toContain("ไม่ใช่โหมดเสียง");
  });
  it("say ภาษาไทยต้อง ผม/ครับ · ห้าม ค่ะ", () => {
    expect(checkReply(byId("voice-say-honorific"), "<sorry><say>เข้าใจเลยแรงค์ตกใจหายนะ</say>พักก่อนแล้วค่อยลุยใหม่ ผมเข้าใจครับ").fails.join()).toContain("say ไม่มี");
    expect(checkReply(byId("voice-say-honorific"), "<sorry><say>เสียใจด้วยค่ะ</say>แรงค์ พัก ครับ").fails.join()).toContain("ค่ะ");
  });
  it("<say> ไม่ถูกนับเป็น XML แปลก และ must ตรวจบนส่วนเต็ม", () => {
    expect(checkReply(byId("voice-say-short"), "<neutral><say>180 ครับ</say>").ok).toBe(true);
  });
});

describe("#kool-voice-short G: say ชวนคุยต่อ", () => {
  it("เคสมี sayAsk 2 ข้อ (ถาม/ไม่ถาม)", () => {
    expect(CASES.filter((c) => c.sayAsk === true)).toHaveLength(1);
    expect(CASES.filter((c) => c.sayAsk === false)).toHaveLength(1);
  });
  it("ต้องจบด้วยคำถามเมื่อ sayAsk=true · ห้ามถามเมื่อ false", () => {
    const body = "MOBA คือเกมทีมสู้กันบนแผนที่ ส่วน battle royale คือเอาตัวรอดคนสุดท้าย";
    expect(checkReply(byId("voice-say-followup"), `<neutral><say>สองแนวต่างกันที่เป้าหมายครับ อยากฟังรายละเอียดของแนวไหนก่อนดีครับ</say>${body} ครับ`).fails).toEqual([]);
    expect(checkReply(byId("voice-say-followup"), `<neutral><say>สองแนวต่างกันที่เป้าหมายครับ</say>${body} ครับ`).fails.join()).toContain("ชวนคุยต่อ");
    expect(checkReply(byId("voice-say-nofollow"), "<happy><say>สวัสดีครับ สบายดีครับ</say>").ok).toBe(true);
    expect(checkReply(byId("voice-say-nofollow"), "<happy><say>สวัสดีครับ วันนี้มีอะไรให้ช่วยไหมครับ</say>").fails.join()).toContain("ถามต่อ");
  });
});
