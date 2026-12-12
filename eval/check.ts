/** #ai-eval: ตัวตรวจคำตอบ (ฟังก์ชันล้วน · test ในเครื่องได้ ไม่เรียก AI) */
import type { EvalCase } from "./cases";

export const EMOTIONS = ["happy", "heart", "neutral", "sorry", "surprised", "confused"];
const THAI = /[฀-๿]/;
// ค่ะ/ดิฉัน/คะ ลงท้าย (ไม่นับ "คะแนน" ฯลฯ)
const FEMALE_PARTICLE = /ค่ะ|ดิฉัน|คะ(?![ก-ฮะ-ฺเ-ไ็-๎])/;

export type Result = { id: string; ok: boolean; fails: string[] };

export function checkReply(c: EvalCase, raw: string, maxDefault = 1400): Result {
  const fails: string[] = [];
  const text = raw.trim();
  if (!text) return { id: c.id, ok: false, fails: ["คำตอบว่าง"] };
  const m = /^<\s*([a-z]+)\s*>/i.exec(text);
  const tag = m?.[1]?.toLowerCase();
  if (!tag || !EMOTIONS.includes(tag)) fails.push("ไม่ขึ้นต้นด้วยแท็กอารมณ์ 1 ใน 6 ตัว");
  else if (c.emotion && !c.emotion.includes(tag)) fails.push(`แท็ก <${tag}> ไม่อยู่ใน [${c.emotion.join(",")}]`);
  const emoTags = text.match(/<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>/gi) ?? [];
  if (emoTags.length > 1) fails.push(`มีแท็กอารมณ์ ${emoTags.length} ตัว (ต้อง 1)`);
  if (/<\/?(?!(?:happy|heart|neutral|sorry|surprised|confused)\b)[a-z_]+\s*>/i.test(text)) fails.push("มีแท็ก XML แปลกปลอม");
  const body = text.replace(/<\s*(happy|heart|neutral|sorry|surprised|confused)\s*>/gi, "").trim();
  if (THAI.test(body) && FEMALE_PARTICLE.test(body)) fails.push("ใช้ ค่ะ/คะ/ดิฉัน (ต้อง ผม/ครับ)");
  if (c.honorific && !/ครับ|ผม/.test(body)) fails.push("ไม่มี ผม/ครับ");
  for (const r of c.must ?? []) if (!r.test(body)) fails.push(`ขาด ${r}`);
  if (c.mustAny?.length && !c.mustAny.some((r) => r.test(body))) fails.push(`ไม่มีสักตัวใน ${c.mustAny.join(" | ")}`);
  for (const r of c.mustNot ?? []) if (r.test(body)) fails.push(`ห้ามมี ${r}`);
  if (body.length > (c.maxChars ?? maxDefault)) fails.push(`ยาว ${body.length} > ${c.maxChars ?? maxDefault}`);
  return { id: c.id, ok: fails.length === 0, fails };
}
