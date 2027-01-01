/** #ixzy-voice + #ixzy-season (issue #272) */
import { describe, expect, it } from "vitest";
import { isSerious, pickVoice, spokenText, VOICE } from "../src/lib/ixzy-voice";
import { CLIPS_TH, CLIP_FILES, clipUrl } from "../src/lib/voice-clips";
import { ixzySeason, seasonHidden } from "../src/lib/ixzy-season";
import { festivalStickers } from "../src/stickers/festivals";
import { DEFAULT_PERSONA, systemPrompt } from "../src/server/ai/brain";
import { loadLocale } from "../src/i18n/load";

describe("เสียงเด็กผู้ชายการ์ตูน", () => {
  it("prompt: ผม/อิ๊กซี่ + คับ · ค้าบบ ไม่เกิน 1 ครั้ง · เรื่องจริงจังกลับเป็น ครับ · กติกาแอดมินชนะ", () => {
    const line = systemPrompt(DEFAULT_PERSONA, "th").split("\n").find((l) => l.includes("In Thai, speak as one"))!;
    for (const w of ["ผม or อิ๊กซี่", "คับ", "at most one ค้าบบ per reply", "never ค่ะ/คะ/ดิฉัน", "use plain ครับ", "apology", "self-harm", "human admin", "legal, account, money", "admin rules below win"]) expect(line).toContain(w);
    expect(line, "ห้ามใส่ชื่อแท็กในบรรทัดนี้ (โมเดลเล็กเขียนแท็กเพี้ยน)").not.toMatch(/<|>/);
  });
  it("ก่อนพูด: ค้าบบบ → ค้าบ · AaiixZ → อิ๊กซี่ · คับ/ครับ และภาษาอื่นไม่เปลี่ยน", () => {
    expect(spokenText("สวัสดีค้าบบบ ผมน้อง AaiixZ คับ")).toBe("สวัสดีค้าบ ผมน้องอิ๊กซี่ คับ");
    expect([spokenText("ค้าบ ครับ"), spokenText("Hi AaiixZ")]).toEqual(["ค้าบ ครับ", "Hi AaiixZ"]);
  });
  it("เลือกเสียง: ผู้หญิงก่อน · มีแต่ผู้ชาย = สูง 1.9 · ปกติ = เสียงแรกของภาษา ไม่แต่ง", () => {
    const v = (name: string, lang = "th-TH") => ({ name, lang });
    const th = [v("Microsoft Niwat Online"), v("Microsoft Premwadee Online"), v("Google UK English Male", "en-GB"), v("Google UK English Female", "en-GB")];
    expect(pickVoice(th, "th-TH", "cartoon")).toEqual({ voice: th[1], pitch: 1.4, rate: 1.08 });
    expect(pickVoice([th[0]], "th-TH", "cartoon").pitch).toBe(VOICE.malePitch);
    expect(pickVoice(th, "en-US", "cartoon").voice).toBe(th[3]);
    expect(pickVoice(th, "th-TH", "normal")).toEqual({ voice: th[0], pitch: 1, rate: 1 });
    expect(pickVoice([v("x", "th_TH")], "th-TH", "cartoon").voice?.name).toBe("x");
    expect(pickVoice([], "ko-KR", "cartoon").voice).toBeUndefined();
  });
  it("เรื่องจริงจัง = เสียงปกติ", () => {
    for (const t of ["โทร 1323 ได้เลยครับ", "เดี๋ยวแอดมินมาดูให้ครับ", "เรื่องคืนเงินต้องรอ", "อ่านข้อกำหนดการใช้งาน", "Call a hotline", "请联系管理员"]) expect(isSerious(t), t).toBe(true);
    expect(isSerious("แพ้ไม่เป็นไรนะ", "sorry")).toBe(true);
    for (const t of ["ไข่เจียวทำง่ายมากคับ", "BTC ราว 3 ล้านบาทคับ", "I love this game", ...Object.values(CLIPS_TH).filter((x) => x !== CLIPS_TH.hello)]) expect(isSerious(t, "happy"), t).toBe(false);
  });
});

describe("คลิปเสียงสำเร็จรูป", () => {
  it("ข้อความตรงกับ i18n ไทยทุกตัวอักษร (แก้คำ = ต้องอัดใหม่)", async () => {
    const { u } = await loadLocale("th");
    expect(CLIPS_TH).toEqual({ hello: u.sup.hello, filler1: u.sup.voice.filler1, filler2: u.sup.voice.filler2, filler3: u.sup.voice.filler3, sample: u.asst.voiceSample });
  });
  it("รายการตรงกับไฟล์จริงใน public/ai/voice/th", () => {
    const files = Object.keys(import.meta.glob("../public/ai/voice/th/*", { query: "?url", import: "default", eager: false })).map((p) => p.split("/").pop()!);
    expect(files.sort()).toEqual(CLIP_FILES.map((id) => `${id}.mp3`).sort());
  });
  it("ไม่มีไฟล์/ภาษาอื่น/คำไม่ตรง = ไม่ใช้คลิป", () => {
    expect(clipUrl(CLIPS_TH.filler1, "th", [])).toBeNull();
    expect(clipUrl(CLIPS_TH.filler1, "lo", ["filler1"])).toBeNull();
    expect(clipUrl(`${CLIPS_TH.filler1} `, "th", ["filler1"])).toBeNull();
    expect(clipUrl(CLIPS_TH.filler1, "th", ["filler1"])).toBe("/chat/ai/voice/th/filler1.mp3");
  });
});

describe("ชุดเทศกาล (เวลาไทย)", () => {
  const th = (d: string, t = "12:00:00") => ixzySeason(Date.parse(`${d}T${t}+07:00`));
  it("วันแรก · วันสุดท้าย · วันถัดไป", () => {
    const rows: [string, string, string | null][] = [
      ["2027-12-17", "23:59:59", null], ["2027-12-18", "00:00:00", "xmas"], ["2027-12-25", "12:00:00", "xmas"], ["2027-12-26", "23:59:59", "xmas"], ["2027-12-27", "00:00:00", "newyear"],
      ["2027-01-02", "23:59:59", "newyear"], ["2027-01-03", "00:00:00", null],
      ["2027-01-29", "23:59:59", null], ["2027-01-30", "00:00:00", "cny"], ["2027-02-09", "23:59:59", "cny"], ["2027-02-10", "00:00:00", "love"], ["2027-02-15", "23:59:59", "love"], ["2027-02-16", "00:00:00", null],
      ["2027-04-05", "23:59:59", null], ["2027-04-06", "00:00:00", "songkran"], ["2027-04-17", "23:59:59", "songkran"], ["2027-04-18", "00:00:00", null],
      ["2027-10-23", "23:59:59", null], ["2027-10-24", "00:00:00", "halloween"], ["2027-11-01", "23:59:59", "halloween"], ["2027-11-02", "00:00:00", null],
    ];
    for (const [d, t, want] of rows) expect(th(d, t), `${d} ${t}`).toBe(want);
  });
  it("ฮาโลวีนเฉพาะตัวอิ๊กซี่ ไม่โผล่ในสติกเกอร์ · ลอยกระทงยังไม่มีวันทางการ = ไม่ใส่", () => {
    expect(festivalStickers(Date.parse("2027-10-31T12:00:00+07:00"))).toEqual([]);
    expect(th("2027-11-13")).toBeNull();
  });
  it("ขอโทษ/หลับ = ซ่อนพลุและหัวใจ ชุดอื่นยังใส่", () => {
    expect([seasonHidden("newyear", "sorry"), seasonHidden("love", "sleep"), seasonHidden("cny", "sorry"), seasonHidden("love", "happy")]).toEqual([true, true, false, false]);
  });
});
