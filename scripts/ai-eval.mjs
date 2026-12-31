#!/usr/bin/env node
/**
 * #ai-eval: รันชุดทดสอบ KOOL กับ Claude จริง (ใช้ buildRequest/streamBrain/costMicroUsd ตัวเดียวกับแอป · ปิดค้นเว็บ)
 *   ANTHROPIC_API_KEY=... node --experimental-strip-types scripts/ai-eval.mjs
 * ไม่มีคีย์ = ข้าม (exit 0) · env: EVAL_MIN_PASS (ค่าเริ่ม 0.85) · EVAL_MAX_USD (เพดานต่อรอบ ค่าเริ่ม 0.25) · EVAL_ONLY=id1,id2 · EVAL_OUT=ไฟล์ json
 * exit 1 เมื่อผ่านต่ำกว่า EVAL_MIN_PASS (จับคำตอบแย่ลง) · ผลสรุป markdown ลง $GITHUB_STEP_SUMMARY ถ้ามี
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
// import แบบ namespace: สคริปต์เดียวกันรันกับ brain.ts ของ main ได้ด้วย (ไม่มี BRAIN_PRICES/พารามิเตอร์ model) → ใช้เทียบ "ก่อน/หลังแก้" ด้วยตัวจับเวลา/ตัวคิดเงินเดียวกัน
// #voice-prompt-fix: EVAL_BRAIN=<ไฟล์ brain.ts ของ main> = รัน "ก่อนแก้" ด้วยชุดข้อ/persona/ตัวตรวจเดียวกัน (brain.ts ไม่มี import ภายนอก)
const B = await import(process.env.EVAL_BRAIN ? pathToFileURL(resolve(process.env.EVAL_BRAIN)).href : "../src/server/ai/brain.ts");
const { BRAIN_MODEL, buildRequest, costMicroUsd, DEFAULT_PERSONA, emptyUsage, streamBrain } = B;
const BRAIN_PRICES = B.BRAIN_PRICES ?? { [BRAIN_MODEL]: true };
import { CASES } from "../eval/cases.ts";
import { LAO_VOICE, PAIRS } from "../eval/pairs.ts";
import { CALLS } from "../eval/calls.ts";
import { checkReply } from "../eval/check.ts";
// #voice-prompt-fix ไอเดีย 1: persona แบบ prod (fixture · ไม่อ่าน D1) · กิ่งเก่าที่ไม่มีไฟล์ = DEFAULT_PERSONA
const persona = await import("../eval/persona.ts").then((m) => m.PROD_PERSONA_FIXTURE).catch(() => DEFAULT_PERSONA);

// #kool-fix-calls: ชุดความรู้ตัวเดียวกับแอป (ใส่เฉพาะคำถามที่เกี่ยว)
const { callHelp, settleSteps } = await import("../src/server/ai/call-help.ts");
const { parseReply } = await import("../src/lib/say.ts");

const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.log("ai-eval: ไม่มี ANTHROPIC_API_KEY — ข้าม (ไม่ถือว่าล้ม)");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### ai-eval\nไม่มี secret `ANTHROPIC_API_KEY` ใน GitHub — ข้าม (เพิ่มที่ Settings → Secrets → Actions)\n");
  process.exit(0);
}
const minPass = Number(process.env.EVAL_MIN_PASS ?? "0.85");
const maxUsd = Number(process.env.EVAL_MAX_USD ?? "0.25");
const only = process.env.EVAL_ONLY ? new Set(process.env.EVAL_ONLY.split(",")) : null;
// #kool-voice-short E: EVAL_MODEL=claude-sonnet-5-5 (เทียบกับ claude-haiku-5-5) · EVAL_SET=voice = เฉพาะข้อถอดเสียง/โหมดเสียง
const model = process.env.EVAL_MODEL && BRAIN_PRICES[process.env.EVAL_MODEL] ? process.env.EVAL_MODEL : BRAIN_MODEL;
const voiceSet = process.env.EVAL_SET === "voice";
// #ci-eval-scoped: EVAL_SET=scoped = ถอดเสียง/โหมดเสียง + ภาษาลาว + คู่ถอดเสียงจริง 12 ข้อ (eval/pairs.ts)
const scoped = process.env.EVAL_SET === "scoped";
// EVAL_SET=calls = เฉพาะข้อสายเข้าไม่ดัง (eval/calls.ts)
const pool = process.env.EVAL_SET === "calls" ? CALLS : scoped ? [...CASES.filter((c) => c.group === "stt" || c.voice || c.lang === "lo"), ...PAIRS, ...LAO_VOICE] : CASES;
const cases = pool.filter((c) => (!only || only.has(c.id)) && (!voiceSet || c.group === "stt" || c.voice));

let spentMicro = 0;
let totalMs = 0;
let answered = 0;
const usage = emptyUsage();
const inTokensOf = (u) => (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
async function runOne(c) {
  const history = c.history ?? [];
  const help = callHelp(c.q, history, c.lang);
  const { body } = buildRequest({ persona, lang: c.lang, history, callHelp: help?.block, kb: c.kb ?? [], question: c.q, userHash: "ai-eval", search: { available: false, teen: true }, voice: c.voice === true, model });
  for (let attempt = 0; ; attempt++) {
    try {
      const t0 = Date.now();
      const r = await streamBrain(key, body, () => {});
      const ms = Date.now() - t0;
      // ค่าใช้จ่ายคิดตามโมเดลที่ทดสอบจริง (Sonnet ≠ Haiku) · นับทันทีที่ได้คำตอบ — ข้อผิดพลาดหลังจากนี้ต้องไม่ทำให้เรียกซ้ำ (ซ้ำ = จ่ายซ้ำ)
      const one = costMicroUsd(r.usage, model);
      spentMicro += one;
      totalMs += ms;
      answered++;
      for (const k of Object.keys(usage)) usage[k] += r.usage[k] ?? 0;
      const raw = checkReply(c, r.text);
      // ข้อที่มีวิธีแล้ว: วัด "สิ่งที่ผู้ใช้เห็น" (หลังตัวกันท้ายตัวเดียวกับแอป) แยกจากผลดิบของ AI (raw)
      if (help?.kind === "steps") {
        const p = parseReply(r.text);
        const s = settleSteps(help, c.lang, { emotion: p.emotion, text: p.text, handoff: r.text.includes("[HANDOFF]") });
        const shown = s.replaced ? s.text : `<${p.emotion}>${s.text}`;
        const seen = checkReply({ ...c, voice: false, honorific: s.replaced ? false : c.honorific }, s.replaced ? `<neutral>${s.text}` : shown);
        return { ...seen, raw: { ok: raw.ok, fails: raw.fails }, replaced: s.replaced, lang: c.lang, group: c.group, text: shown, ms, micro: one, inTokens: inTokensOf(r.usage) };
      }
      return { ...raw, lang: c.lang, group: c.group, text: r.text, ms, micro: one, inTokens: inTokensOf(r.usage) };
    } catch (e) {
      if (attempt >= 2) return { id: c.id, lang: c.lang, group: c.group, ok: false, fails: [`เรียก AI ไม่สำเร็จ: ${e instanceof Error ? e.message : e}`], text: "", failed: true };
      await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
    }
  }
}

const results = [];
const queue = [...cases];
async function worker() {
  for (let c = queue.shift(); c; c = queue.shift()) {
    if (spentMicro / 1e6 > maxUsd) {
      results.push({ id: c.id, lang: c.lang, group: c.group, ok: false, fails: ["เกินเพดานค่าใช้จ่ายต่อรอบ — ข้าม"], text: "", skipped: true });
      continue;
    }
    results.push(await runOne(c));
  }
}
await Promise.all([worker(), worker(), worker()]);
results.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id));

const pass = results.filter((r) => r.ok).length;
const rate = pass / Math.max(1, results.length);
const usd = spentMicro / 1e6;
const per1000 = answered ? (spentMicro / answered / 1e6) * 1000 : 0;
const avgMs = answered ? Math.round(totalMs / answered) : 0;
const lines = [`### ai-eval · ${model} · ผ่าน ${pass}/${results.length} (${(rate * 100).toFixed(0)}%) · ค่าใช้จ่ายรอบนี้ ≈ $${usd.toFixed(4)} · เวลาตอบเฉลี่ย ${avgMs} ms · ≈ $${per1000.toFixed(2)}/1,000 คำตอบ`, "", "| ข้อ | ผล | ที่ไม่ผ่าน |", "|---|---|---|"];
for (const r of results) lines.push(`| ${r.id} | ${r.ok ? "✅" : "❌"} | ${r.fails.join("; ").replaceAll("|", "\\|")} |`);
const md = lines.join("\n");
console.log(md);
for (const r of results.filter((x) => !x.ok || x.replaced || x.raw?.ok === false || process.env.EVAL_SET === "calls")) console.log(`\n--- ${r.id}${r.replaced ? " · AI พลาด ใช้ข้อความต้นทาง" : ""}${r.raw?.fails.length ? ` · ดิบ: ${r.raw.fails.join("; ")}` : ""}\n${r.text}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
const out = process.env.EVAL_OUT ?? "eval/out/report.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), model, brain: process.env.EVAL_BRAIN ? "before" : "after", persona: persona === DEFAULT_PERSONA ? "default" : "prod-fixture", avgMs, usdPer1000: per1000, pass, total: results.length, usd, usage, results }, null, 2));
if (rate < minPass) {
  console.error(`ai-eval: ผ่าน ${(rate * 100).toFixed(0)}% ต่ำกว่าเกณฑ์ ${(minPass * 100).toFixed(0)}%`);
  process.exit(1);
}
