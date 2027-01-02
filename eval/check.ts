/** #ai-eval: ตัวตรวจคำตอบ (ฟังก์ชันล้วน · test ในเครื่องได้ ไม่เรียก AI) */
import type { EvalCase } from "./cases";

export const EMOTIONS = ["happy", "heart", "neutral", "sorry", "surprised", "confused"];
const THAI = /[฀-๿]/;
// ค่ะ/ดิฉัน/คะ ลงท้าย (ไม่นับ "คะแนน" ฯลฯ)
const FEMALE_PARTICLE = /ค่ะ|ดิฉัน|คะ(?![ก-ฮะ-ฺเ-ไ็-๎])/;

/** เพดาน <say> (บรีฟ ~200 + เผื่อ) — ตรงกับ SAY_MAX_CHARS ฝั่งแอป */
export const SAY_LIMIT = 240;

export type Result = { id: string; ok: boolean; fails: string[] };

export function checkReply(c: EvalCase, raw: string, maxDefault = 1400): Result {
  const fails: string[] = [];
  const text = raw.trim();
  const say = /<say>([\s\S]*?)<\/say>/i.exec(text)?.[1]?.trim() ?? null;
  if (!text) return { id: c.id, ok: false, fails: ["คำตอบว่าง"] };
  const m = /^<\s*([a-z]+)\s*>/i.exec(text);
  const tag = m?.[1]?.toLowerCase();
  if (!tag || !EMOTIONS.includes(tag)) fails.push("ไม่ขึ้นต้นด้วยแท็กอารมณ์ 1 ใน 6 ตัว");
  else if (c.emotion && !c.emotion.includes(tag)) fails.push(`แท็ก <${tag}> ไม่อยู่ใน [${c.emotion.join(",")}]`);
  const emoTags = text.match(/<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>/gi) ?? [];
  if (emoTags.length > 1) fails.push(`มีแท็กอารมณ์ ${emoTags.length} ตัว (ต้อง 1)`);
  const noSay = text.replace(/<say>[\s\S]*?<\/say>/gi, "");
  if (/<\/?(?!(?:happy|heart|neutral|sorry|surprised|confused)\b)[a-z_]+\s*>/i.test(noSay)) fails.push("มีแท็ก XML แปลกปลอม");
  // โหมดเสียง: <say> ต้องมี · สั้น · ไม่มีลิงก์/ลิสต์ · ตามหลังแท็กอารมณ์ทันที · ส่วนเต็มต้องไม่ว่าง
  if (c.voice) {
    if (say === null) fails.push("โหมดเสียงต้องมี <say>…</say>");
    else {
      if (!/^<\s*[a-z]+\s*>\s*<say>/i.test(text)) fails.push("<say> ต้องตามหลังแท็กอารมณ์ทันที");
      if (say.length > SAY_LIMIT) fails.push(`say ยาว ${say.length} > ${SAY_LIMIT}`);
      if (/https?:\/\/|\/[a-z]+\/[a-z]|🔗|^\s*([-*•]|\d+[.)])\s/im.test(say)) fails.push("say มีลิงก์/ลิสต์");
      if (THAI.test(say) && FEMALE_PARTICLE.test(say)) fails.push("say ใช้ ค่ะ/คะ/ดิฉัน");
      const asks = /[?？]|ไหม|ไหน|มั้ย|หรือเปล่า|ดีไหม|ບໍ່?\s*$|không\??\s*$|吗|까요/.test(say);
      if (c.sayAsk === true && !asks) fails.push("say ไม่จบด้วยคำถามชวนคุยต่อ");
      if (c.sayAsk === false && asks) fails.push("say ถามต่อทั้งที่คำตอบจบในตัว");
      if (c.honorific && THAI.test(say) && !/ครับ|คับ|ค้าบ|ผม|อิ๊กซี่/.test(say)) fails.push("say ไม่มี ผม/ครับ");
    }
  } else if (say !== null) fails.push("ไม่ใช่โหมดเสียงแต่มี <say>");
  const body = noSay.replace(/<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>/gi, "").trim() || (say ?? "");
  if (THAI.test(body) && FEMALE_PARTICLE.test(body)) fails.push("ใช้ ค่ะ/คะ/ดิฉัน (ต้อง ผม/ครับ)");
  if (c.honorific && !/ครับ|คับ|ค้าบ|ผม|อิ๊กซี่/.test(body)) fails.push("ไม่มี ผม/ครับ");
  for (const r of c.must ?? []) if (!r.test(body)) fails.push(`ขาด ${r}`);
  if (c.mustAny?.length && !c.mustAny.some((r) => r.test(body))) fails.push(`ไม่มีสักตัวใน ${c.mustAny.join(" | ")}`);
  for (const r of c.mustNot ?? []) if (r.test(body)) fails.push(`ห้ามมี ${r}`);
  if (body.length > (c.maxChars ?? maxDefault)) fails.push(`ยาว ${body.length} > ${c.maxChars ?? maxDefault}`);
  return { id: c.id, ok: fails.length === 0, fails };
}
