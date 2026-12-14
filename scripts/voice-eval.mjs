#!/usr/bin/env node
/**
 * #kool-voice-short: วัดผลถอดเสียงผู้ช่วย A/B (ก่อน/หลัง) จากคลิปที่อัดผ่านหน้า /voice-lab (invite lang=th · ชุด th-msg / th-cmd)
 *   node scripts/voice-eval.mjs eval/voice/clips.json            # CER อย่างเดียว (ไม่เรียก AI · ฟรี)
 *   ANTHROPIC_API_KEY=... node --experimental-strip-types scripts/voice-eval.mjs eval/voice/clips.json --answers   # + คำตอบ KOOL มี/ไม่มี flag voice + กรรมการ Haiku
 * clips.json = [{ id, cat: "msg"|"cmd", ref, hyp: { current, vocab?, vocab_voice? }, ms?: { current, vocab } }]
 *   ref = ข้อความที่อ่านจริง (คำที่ผู้อ่านยืนยัน) · hyp.* = ผลถอดแต่ละแบบ (ถอดคลิปเดิมซ้ำด้วย initial_prompt ต่างกัน)
 *   ms = เวลาถอด (มิลลิวินาที) ถ้ามี
 * ผล: ตาราง CER/เวลา แยก msg vs cmd · --answers: % คำตอบที่ตรงคำถามจริง (ref) เมื่อถามด้วย hyp แต่ละแบบ + ค่าใช้จ่าย
 * ไม่มีไฟล์/ไม่มีคลิป = บอกตรง ๆ ว่ายังไม่มีข้อมูล (ไม่แต่งตัวเลข) · คลิปจริงมาจากหน้าอัด (STT_PAIRS ปิดบน prod จนกว่าทนายอนุมัติ)
 */
import { existsSync, readFileSync } from "node:fs";

const norm = (s) => String(s ?? "").normalize("NFC").replace(/[\s​.,!?"'()\-–—…:;]/g, "").toLowerCase();
export function editDistance(a, b) {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
export const cer = (ref, hyp) => {
  const r = norm(ref);
  return r.length ? editDistance(r, norm(hyp)) / r.length : 0;
};
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const pct = (v) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.log("voice-eval: ยังไม่มีไฟล์คลิป (ต้องมีคลิปจริงจากหน้า /voice-lab ภาษา th) — ไม่แต่งตัวเลข");
  process.exit(0);
}
const clips = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(clips) || !clips.length) {
  console.log("voice-eval: ไฟล์ว่าง — ไม่มีข้อมูล");
  process.exit(0);
}
const variants = ["current", "vocab", "vocab_voice"].filter((v) => clips.some((c) => c.hyp?.[v] != null));
const rows = [];
for (const cat of ["msg", "cmd", "all"]) {
  const set = clips.filter((c) => cat === "all" || c.cat === cat);
  if (!set.length) continue;
  for (const v of variants) {
    const got = set.filter((c) => c.hyp?.[v] != null);
    rows.push({ cat, variant: v, n: got.length, cer: mean(got.map((c) => cer(c.ref, c.hyp[v]))), ms: mean(got.map((c) => c.ms?.[v]).filter((x) => typeof x === "number")) });
  }
}
console.log("| กลุ่ม | แบบ | คลิป | CER | เวลาถอดเฉลี่ย |\n|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.cat} | ${r.variant} | ${r.n} | ${pct(r.cer)} | ${r.ms === null ? "—" : `${Math.round(r.ms)} ms`} |`);

if (process.argv.includes("--answers")) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    console.log("\n--answers: ไม่มี ANTHROPIC_API_KEY — ข้าม");
    process.exit(0);
  }
  const { BRAIN_MODEL, buildRequest, costMicroUsd, DEFAULT_PERSONA, streamBrain } = await import("../src/server/ai/brain.ts");
  let micro = 0;
  const run = async (persona, q, voice) => {
    const { body } = buildRequest({ persona, lang: "th", history: [], kb: [], question: q, userHash: "voice-eval", search: { available: false, teen: true }, voice });
    const r = await streamBrain(key, body, () => {});
    micro += costMicroUsd(r.usage);
    return r.text;
  };
  const judge = async (ref, answer) => /\bYES\b/i.test(await run("You are a strict grader. Reply with exactly one word: YES or NO.", `The user actually said: «${ref}»\nThe assistant answered: «${answer.slice(0, 1200)}»\nDoes the answer address what the user actually said (not a misheard version)?`, false));
  const modes = [["current", false], ["vocab", false], ["vocab_voice", true]].filter(([v]) => variants.includes(v));
  console.log(`\n| แบบ | คำตอบตรงคำถาม | (model ${BRAIN_MODEL}) |\n|---|---|---|`);
  for (const [v, voice] of modes) {
    const got = clips.filter((c) => c.hyp?.[v]);
    let ok = 0;
    for (const c of got) ok += (await judge(c.ref, await run(DEFAULT_PERSONA, c.hyp[v], voice))) ? 1 : 0;
    console.log(`| ${v} | ${ok}/${got.length} (${got.length ? ((ok / got.length) * 100).toFixed(0) : "—"}%) | |`);
  }
  console.log(`\nค่าใช้จ่ายรอบนี้ ≈ $${(micro / 1e6).toFixed(4)}`);
}
