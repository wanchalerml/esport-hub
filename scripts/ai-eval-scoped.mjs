#!/usr/bin/env node
/**
 * #ci-eval-scoped (Kelvin 15 ธ.ค.): สรุปรอบ eval ใน PR — Haiku vs Sonnet แยกกลุ่ม (ถอดเสียง/โหมดเสียง · ลาว · คู่ถอดเสียงจริง 12 ข้อ)
 * + ค่าใช้จ่ายรอบนี้ (จาก usage จริง × ราคาใน brain.ts BRAIN_PRICES) + ยอดสะสมเดือนนี้ (รายงานของรอบก่อน ๆ ใน prev/) เทียบเพดาน $5
 *   node scripts/ai-eval-scoped.mjs <out> [prev]   → พิมพ์ markdown + เขียน <out>/comment.md (ไม่เรียก AI · ไม่มีค่าใช้จ่าย)
 * prev/ = โฟลเดอร์ที่มีรายงาน *.json ของรอบอื่นในเดือนนี้ (workflow ดาวน์โหลดจาก artifact) · ไม่มี = นับเฉพาะรอบนี้
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MONTHLY_CAP_USD = 5;
export const RUN_CAP_USD = 0.38;
const valid = (r) => !r.skipped && !r.failed;

export function stat(rep, pick = () => true) {
  if (!rep) return null;
  const rs = rep.results.filter(pick);
  const ok = rs.filter(valid);
  const pass = ok.filter((r) => r.ok).length;
  const micro = ok.reduce((n, r) => n + (r.micro ?? 0), 0);
  return { n: rs.length, valid: ok.length, pass, rate: ok.length ? pass / ok.length : 0, skipped: rs.filter((r) => r.skipped).length, failed: rs.filter((r) => r.failed).length, ms: ok.length ? Math.round(ok.reduce((n, r) => n + (r.ms ?? 0), 0) / ok.length) : 0, per1000: ok.length ? (micro / ok.length / 1e6) * 1000 : 0 };
}

/** แนะนำรุ่น: Sonnet เฉพาะเมื่อดีกว่า Haiku ≥ 10 จุด% ในข้อเสียง/ลาว/คู่จริง และทั้งสองรุ่นได้ผลครบพอ · ไม่งั้นคง Haiku (ถูกกว่ามาก) */
export function recommend(h, s) {
  if (!h?.valid || !s?.valid) return { model: "claude-haiku-5-5", why: "ผลไม่ครบทั้งสองรุ่น — คง Haiku ไว้ก่อน" };
  const gap = (s.rate - h.rate) * 100;
  const ratio = h.per1000 ? s.per1000 / h.per1000 : 0;
  if (gap >= 10) return { model: "claude-sonnet-5-5", why: `Sonnet ผ่านมากกว่า ${gap.toFixed(0)} จุด% ในข้อเสียง/ลาว/คู่จริง (แพงกว่า ≈ ${ratio.toFixed(0)}×) — Kelvin ตัดสินก่อนเปลี่ยน (prod ยังคง Haiku)` };
  return { model: "claude-haiku-5-5", why: `ต่างกัน ${gap.toFixed(0)} จุด% (< 10) แต่ Sonnet แพงกว่า ≈ ${ratio.toFixed(0)}× — คง Haiku` };
}

/** รวม $ จากรายงาน *.json (ทุกระดับในโฟลเดอร์) — ใช้ฟิลด์ usd ที่ ai-eval.mjs เขียน */
export function sumUsd(dir) {
  if (!dir || !existsSync(dir)) return { usd: 0, files: 0 };
  let usd = 0;
  let files = 0;
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".json")) {
        try {
          const j = JSON.parse(readFileSync(p, "utf8"));
          if (typeof j.usd === "number") {
            usd += j.usd;
            files++;
          }
        } catch {
          // ไม่ใช่รายงาน
        }
      }
    }
  };
  walk(dir);
  return { usd, files };
}

if (typeof process !== "undefined" && process.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? "out";
  const prevDir = process.argv[3];
  const load = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : null);
  // #voice-prompt-fix: มีรอบ "Haiku ก่อนแก้" (brain.ts ของ main) = เพิ่มคอลัมน์ซ้ายสุด
  const before = load("haiku-before.json");
  const runs = [...(before ? [["Haiku ก่อนแก้", before]] : []), [before ? "Haiku หลังแก้" : "Haiku", load("haiku.json")], ["Sonnet", load("sonnet.json")]];
  const cell = (s) => (s ? `${s.pass}/${s.valid} (${Math.round(s.rate * 100)}%)${s.skipped ? ` · ข้าม ${s.skipped}` : ""}${s.failed ? ` · เรียกไม่สำเร็จ ${s.failed}` : ""}` : "—");
  const groups = [
    ["ถอดเสียง/โหมดเสียง (ชุดเดิม)", (r) => r.group !== "pairs" && r.lang !== "lo"],
    ["ภาษาลาว", (r) => r.lang === "lo"],
    ["คู่ถอดเสียงจริง 12 ข้อ (superapp-v28-01)", (r) => r.group === "pairs"],
    ["ทั้งหมด", () => true],
  ];
  const L = ["<!-- ai-eval-scoped -->", `### AI eval (#ci-eval-scoped) — ${before ? "Haiku ก่อน/หลังแก้ + Sonnet" : "Haiku vs Sonnet"}`, "", `| ชุดข้อ | ${runs.map(([n]) => n).join(" | ")} |`, `|---|${runs.map(() => "---|").join("")}`];
  for (const [label, pick] of groups) L.push(`| ${label} | ${runs.map(([, r]) => cell(stat(r, pick))).join(" | ")} |`);
  const all = runs.map(([, r]) => stat(r));
  L.push(`| เวลาตอบเฉลี่ย (ms) | ${all.map((s) => (s ? s.ms : "—")).join(" | ")} |`, `| ≈ $ ต่อ 1,000 คำตอบ | ${all.map((s) => (s ? s.per1000.toFixed(2) : "—")).join(" | ")} |`);
  const rec = recommend(all[runs.length - 2], all[runs.length - 1]);
  L.push("", `**รุ่นที่แนะนำ: ${rec.model}** — ${rec.why}`);
  if (before) {
    const b = stat(before);
    const a = all[runs.length - 2];
    if (b?.valid && a?.valid) L.push(`**Haiku ก่อน → หลังแก้: ${b.pass}/${b.valid} → ${a.pass}/${a.valid} (${Math.round((a.rate - b.rate) * 100) >= 0 ? "+" : ""}${Math.round((a.rate - b.rate) * 100)} จุด%)** · persona ${before.persona ?? "?"} · ชุดข้อ/ตัวตรวจเดียวกัน`);
  }
  // คู่จริงรายข้อ
  const ids = [...new Set(runs.flatMap(([, r]) => (r?.results ?? []).filter((x) => x.group === "pairs" || x.lang === "lo").map((x) => x.id)))];
  if (ids.length) {
    L.push("", "<details><summary>คู่ถอดเสียงจริง + ลาว รายข้อ</summary>", "", `| ข้อ | ${runs.map(([n]) => n).join(" | ")} |`, `|---|${runs.map(() => "---|").join("")}`);
    for (const id of ids) L.push(`| ${id} | ${runs.map(([, r]) => { const x = r?.results.find((y) => y.id === id); return !x ? "—" : x.skipped ? "ข้าม" : x.failed ? "เรียกไม่สำเร็จ" : x.ok ? "✅" : `❌ ${x.fails.join("; ").replaceAll("|", "\\|").slice(0, 100)}`; }).join(" | ")} |`);
    L.push("", "</details>");
  }
  // #kool-fix-calls: ชุดสายเข้าไม่ดัง (Haiku) — ผลรายข้อ + ตัวอย่างถาม–ตอบจริง
  const calls = load("calls.json");
  if (calls) {
    const c = stat(calls);
    L.push("", `**สายเข้าไม่ดัง (#kool-fix-calls) Haiku: ${cell(c)}** · $${calls.usd.toFixed(4)} · ≈ $${c.per1000.toFixed(2)}/1,000 คำตอบ`, "");
    const withSteps = calls.results.filter((r) => r.raw);
    if (withSteps.length) L.push(`ผลดิบของ AI ก่อนตัวกันท้าย (ข้อที่มีวิธี): ${withSteps.filter((r) => r.raw.ok).length}/${withSteps.length} · ระบบใช้ข้อความต้นทางแทน ${withSteps.filter((r) => r.replaced).length} ข้อ`, "");
    // token จริงที่ชุดความรู้เพิ่มต่อคำถาม = ข้อที่ได้ชุดความรู้ − ค่าเฉลี่ยข้อนอกเรื่อง (call-off-*) ภาษาไทย
    const base = calls.results.filter((r) => r.id.startsWith("call-off") && r.inTokens);
    const avg = (rows) => rows.reduce((n, r) => n + r.inTokens, 0) / rows.length;
    const plus = (re) => calls.results.filter((r) => re.test(r.id) && r.inTokens).map((r) => `${r.id.slice(5)} +${Math.round(r.inTokens - avg(base))}`).join(" · ");
    if (base.length) L.push(`token ขาเข้าที่เพิ่มต่อคำถาม (จาก usage จริง · ฐาน ${Math.round(avg(base))}): ${plus(/^call-(samsung|xiaomi|oppo|vivo|huawei|general|ask-brand|lo-)/)}`, "");
    L.push("<details><summary>สายเข้าไม่ดัง รายข้อ + คำตอบ</summary>", "");
    for (const r of calls.results) L.push(`- ${r.ok ? "✅" : "❌"} ${r.id}${r.replaced ? " · ใช้ข้อความต้นทางแทน" : ""}${r.raw && !r.raw.ok ? ` · AI ดิบ: ${r.raw.fails.join("; ").slice(0, 120)}` : ""}${r.fails.length ? ` · ${r.fails.join("; ").slice(0, 160)}` : ""}`, "", ...String(r.text ?? "").split("\n").map((x) => `  > ${x.replaceAll("<", "&lt;")}`), "");
    L.push("</details>");
  }
  const run = runs.reduce((n, [, r]) => n + (r?.usd ?? 0), 0) + (calls?.usd ?? 0);
  const prev = sumUsd(prevDir);
  const month = prev.usd + run;
  L.push("", "#### ค่าใช้จ่าย (คำนวณจาก usage จริง: input/output/cache tokens × ราคาใน `BRAIN_PRICES`)",
    `- รอบนี้: **$${run.toFixed(4)}** (เพดานต่อรอบ $${RUN_CAP_USD.toFixed(2)} — สคริปต์หยุดเองเมื่อเกิน)`,
    `- สะสมเดือนนี้ (รอบ AI eval ใน GitHub ${prev.files ? `${prev.files} รายงานก่อนหน้า + ` : ""}รอบนี้): **$${month.toFixed(4)} / $${MONTHLY_CAP_USD}** (${((month / MONTHLY_CAP_USD) * 100).toFixed(1)}%)`,
    "- ไม่รวมการใช้คีย์นอก workflow นี้ · ยอดจริงดูที่ Anthropic Console workspace esport-ci-eval");
  const md = L.join("\n");
  console.log(md);
  writeFileSync(join(dir, "comment.md"), md);
  writeFileSync(join(dir, "cost.json"), JSON.stringify({ runUsd: run, month, recommend: rec.model }));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}
