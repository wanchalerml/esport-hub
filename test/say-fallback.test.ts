import { describe, expect, it } from "vitest";
import { firstSentenceEnd, normalizeReply, parseReply, SayStream, splitSay } from "../src/lib/say";
import brainSrc from "../src/server/ai/brain.ts?raw";
import supportSrc from "../src/server/services/support.ts?raw";

/** #say-fallback: ฝั่งแอปเติม <neutral> + ตัดประโยคแรกเป็น say เมื่อ AI ไม่ส่ง <say> (ไม่แตะ prompt ใน brain.ts) */
function run(chunks: string[], autoSay = true) {
  const out = { say: [] as string[], text: "", order: [] as string[] };
  const s = new SayStream(
    (x) => (out.say.push(x), out.order.push("say")),
    (t) => ((out.text += t), out.order.push("text")),
    { autoSay },
  );
  for (const c of chunks) s.push(c);
  s.end();
  return out;
}

describe("#say-fallback SayStream autoSay", () => {
  it("ไม่มี <say> → ประโยคแรกเป็น say ทันทีที่ครบประโยค (ก่อนคำตอบจบ) · ข้อความเต็มไม่หาย", () => {
    const o = run(["Sure, I can help. ", "Here are the steps", " in detail."]);
    expect(o.say).toEqual(["Sure, I can help."]);
    expect(o.text).toBe("Sure, I can help. Here are the steps in detail.");
    expect(o.order.slice(0, 2)).toEqual(["text", "say"]); // say มาหลังชิ้นแรก ไม่รอ end
  });

  it("ไทยไม่มีจุด → ตัดที่ช่องว่างหลัง 40 ตัว", () => {
    const th = "ได้เลยครับ ผมจะช่วยดูเรื่องการตั้งค่าห้องให้นะครับ ขั้นแรกเปิดเมนูตั้งค่า แล้วเลือกห้อง";
    const o = run([th.slice(0, 20), th.slice(20)]);
    expect(o.say).toHaveLength(1);
    expect(th.startsWith(o.say[0])).toBe(true);
    expect(o.say[0].length).toBeGreaterThanOrEqual(40);
    expect(o.text).toBe(th);
  });

  it("ลาว + ขึ้นบรรทัดใหม่ = จบประโยค", () => {
    const o = run(["ສະບາຍດີ ຂ້ອຍຊ່ວຍໄດ້\n", "ລາຍລະອຽດ..."]);
    expect(o.say).toEqual(["ສະບາຍດີ ຂ້ອຍຊ່ວຍໄດ້"]);
  });

  it("คำตอบสั้นไม่มีจุด → ทั้งก้อนเป็น say ตอนจบ", () => {
    expect(run(["โอเคครับ"]).say).toEqual(["โอเคครับ"]);
  });

  it("มี <say> แล้ว = ใช้ของ AI ไม่ตัดซ้ำ", () => {
    const o = run(["<say>สั้น ๆ</say>", "คำตอบเต็ม. ยาว."]);
    expect(o.say).toEqual(["สั้น ๆ"]);
    expect(o.text).toBe("คำตอบเต็ม. ยาว.");
  });

  it("<say> ไม่ปิดแท็ก → ตัดประโยคแรกจากข้อความที่ปล่อยออกมา", () => {
    const o = run(["<say>ลืมปิดแท็ก. ต่อ"]);
    expect(o.say).toEqual(["ลืมปิดแท็ก."]);
  });

  it("ลิงก์/มาร์กดาวน์ไม่ถูกพูด", () => {
    expect(run(["**ดูที่** https://x.y/z ได้เลยครับ. ต่อ"]).say).toEqual(["ดูที่ ได้เลยครับ."]);
  });

  it("autoSay ปิด (โหมดแชท) = พฤติกรรมเดิม", () => {
    expect(run(["Sure. More."], false).say).toEqual([]);
  });

  it("แท็กอารมณ์ที่หลุดมาหลัง </say> ไม่โผล่ในข้อความ", () => {
    expect(splitSay("<say>ได้</say><happy> เต็ม").text).toBe("เต็ม");
  });

  it("firstSentenceEnd: ตัวเลขข้อ '1.' สั้นเกินไม่นับ · ยังไม่ครบ = 0", () => {
    expect(firstSentenceEnd("1. ")).toBe(0);
    expect(firstSentenceEnd("ยังพิมพ์ไม่จบ")).toBe(0);
    expect(firstSentenceEnd("Hello there. x")).toBe(12);
  });
});

describe("#say-fallback parseReply/normalizeReply", () => {
  it("ไม่มีแท็กอารมณ์ + ไม่มี <say> → เติม <neutral> + say ประโยคแรก", () => {
    expect(normalizeReply("Sure thing. Details here.")).toBe("<neutral><say>Sure thing.</say>Sure thing. Details here.");
  });

  it("ครบแล้ว = คงเดิม", () => {
    expect(parseReply("<happy><say>ได้เลย</say>เต็ม")).toEqual({ emotion: "happy", say: "ได้เลย", text: "เต็ม" });
  });

  it("<say> มาก่อนแท็กอารมณ์ → ย้ายอารมณ์มาหน้า", () => {
    expect(parseReply("<say>ขอโทษครับ</say><sorry>รายละเอียด")).toEqual({ emotion: "sorry", say: "ขอโทษครับ", text: "รายละเอียด" });
  });

  it("ว่าง = say ว่าง", () => {
    expect(parseReply("")).toEqual({ emotion: "neutral", say: "", text: "" });
    // แท็กปิดท้ายคำตอบไม่ลงแชท
    expect(parseReply("<sorry>ลองเช็กครับ\n</sorry>")).toMatchObject({ emotion: "sorry", text: "ลองเช็กครับ" });
    expect(parseReply("<neutral><say>สั้น</say>เต็ม https://a.b/c?lang=th</reasoning_effort>").text).toBe("เต็ม https://a.b/c?lang=th");
    expect(parseReply("<neutral><say>สั้น</say>")).toMatchObject({ say: "สั้น", text: "สั้น" });
    expect(parseReply("<neutral>ใช้ <b>หนา</b>").text).toBe("ใช้ <b>หนา</b>");
  });
});

describe("#say-fallback ขอบเขต", () => {
  it("ไม่แตะ brain.ts (prompt) · support ใช้ autoSay เฉพาะโหมดเสียงที่ใช้ say (ไม่ใช่โหมดพูดเต็ม) + parseReply ตอนบันทึก", () => {
    expect(brainSrc).not.toContain("say-fallback");
    expect(supportSrc).toContain("new SayStream(onSay, onFull, { autoSay: sayOn })");
    expect(supportSrc).toContain("parseReply(out.text)");
  });
});
