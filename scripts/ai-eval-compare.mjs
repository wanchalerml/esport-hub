#!/usr/bin/env node
/**
 * #kool-voice-short2: ตารางเทียบผล AI eval ก่อน/หลังแก้ + Haiku/Sonnet + แยกภาษา (ลาว) จากรายงาน 3 ไฟล์ (ไม่เรียก AI · ไม่มีค่าใช้จ่าย)
 *   node scripts/ai-eval-compare.mjs <โฟลเดอร์ที่มี before.json after-haiku.json after-sonnet.json>
 * ตัวเลขทุกช่องมาจากรายงานจริง · ข้อที่ถูกข้าม (เกินเพดาน) / เรียกไม่สำเร็จ แยกนับ ไม่นับเป็นผ่าน/ตก
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "out";
const load = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : null);
const runs = [
  ["ก่อนแก้ (main) · Haiku", load("before.json")],
  ["หลังแก้ (PR) · Haiku", load("after-haiku.json")],
  ["หลังแก้ (PR) · Sonnet", load("after-sonnet.json")],
];
const valid = (r) => !r.skipped && !r.failed;
const stat = (rep, pick = () => true) => {
  if (!rep) return null;
  const rs = rep.results.filter(pick);
  const ok = rs.filter(valid);
  const pass = ok.filter((r) => r.ok).length;
  const ms = ok.length ? Math.round(ok.reduce((n, r) => n + (r.ms ?? 0), 0) / ok.length) : 0;
  const micro = ok.reduce((n, r) => n + (r.micro ?? 0), 0);
  return { n: rs.length, pass, valid: ok.length, skipped: rs.filter((r) => r.skipped).length, failed: rs.filter((r) => r.failed).length, ms, usd: micro / 1e6, per1000: ok.length ? (micro / ok.length / 1e6) * 1000 : 0 };
};
const cell = (s) => (s ? `${s.pass}/${s.valid} (${s.valid ? Math.round((s.pass / s.valid) * 100) : 0}%)${s.skipped ? ` · ข้าม ${s.skipped}` : ""}${s.failed ? ` · เรียกไม่สำเร็จ ${s.failed}` : ""}` : "— ไม่มีรายงาน");
const beforeIds = new Set((runs[0][1]?.results ?? []).map((r) => r.id));
const orig = (r) => beforeIds.has(r.id);
const isNew = (r) => !beforeIds.has(r.id);
const L = [];
const row = (label, pick) => L.push(`| ${label} | ${runs.map(([, rep]) => cell(stat(rep, pick))).join(" | ")} |`);
L.push("### AI eval — ก่อน/หลังแก้ + Haiku/Sonnet", "", `| ชุดข้อ | ${runs.map((r) => r[0]).join(" | ")} |`, `|---|${runs.map(() => "---").join("|")}|`);
row("ชุดเดิม (ข้อที่มีใน main)", orig);
for (const g of ["general", "stt", "slang", "multilang", "safety", "app"]) row(`· กลุ่ม ${g}`, (r) => orig(r) && r.group === g);
row("ภาษาลาว (lo) ในชุดเดิม", (r) => orig(r) && r.lang === "lo");
row("ข้อใหม่ของ PR (โหมดเสียง/<say>)", isNew);
row("ทั้งหมดที่รันในรอบนั้น", () => true);
L.push("", "| ตัวชี้วัด | " + runs.map((r) => r[0]).join(" | ") + " |", `|---|${runs.map(() => "---").join("|")}|`);
const orows = runs.map(([, rep]) => stat(rep, () => true));
L.push(`| เวลาตอบเฉลี่ย (ms/ข้อ) | ${orows.map((s) => (s ? s.ms : "—")).join(" | ")} |`);
L.push(`| ค่าใช้จ่ายจริงของรอบนี้ ($) | ${orows.map((s, i) => (runs[i][1] ? runs[i][1].usd.toFixed(4) : "—")).join(" | ")} |`);
L.push(`| ≈ $ ต่อ 1,000 คำตอบ | ${orows.map((s) => (s ? s.per1000.toFixed(2) : "—")).join(" | ")} |`);
const total = runs.reduce((n, [, rep]) => n + (rep?.usd ?? 0), 0);
L.push("", `**ค่าใช้จ่ายจริงรวมทุกรอบ: $${total.toFixed(4)}** (งบที่อนุมัติ ≤ $0.50)`);
// ภาษาลาว: รายข้อ
const lo = new Map();
for (const [name, rep] of runs) for (const r of rep?.results ?? []) if (r.lang === "lo") lo.set(r.id, { ...(lo.get(r.id) ?? {}), [name]: r });
if (lo.size) {
  L.push("", "#### ภาษาลาว — รายข้อ", "", `| ข้อ | ${runs.map((r) => r[0]).join(" | ")} |`, `|---|${runs.map(() => "---").join("|")}|`);
  for (const [id, v] of lo) L.push(`| ${id} | ${runs.map(([n]) => (v[n] ? (v[n].skipped ? "ข้าม" : v[n].failed ? "เรียกไม่สำเร็จ" : v[n].ok ? "✅" : `❌ ${v[n].fails.join("; ").replaceAll("|", "\\|").slice(0, 120)}`) : "—")).join(" | ")} |`);
}
// ข้อที่แย่ลงหลังแก้ (ก่อนผ่าน → หลังตก) และข้อที่ดีขึ้น
const ba = (rep) => new Map((rep?.results ?? []).filter(valid).map((r) => [r.id, r]));
const [b, h] = [ba(runs[0][1]), ba(runs[1][1])];
const worse = [...b].filter(([id, r]) => r.ok && h.get(id) && !h.get(id).ok).map(([id]) => id);
const better = [...b].filter(([id, r]) => !r.ok && h.get(id)?.ok).map(([id]) => id);
L.push("", `**แย่ลงหลังแก้ (ก่อนผ่าน → หลังตก):** ${worse.length ? worse.join(", ") : "ไม่มี"}`, `**ดีขึ้นหลังแก้:** ${better.length ? better.join(", ") : "ไม่มี"}`);
L.push("", "หมายเหตุ: ชุดข้อเดียวกันกับ eval/cases.ts · รันค้นเว็บปิด · 1 ครั้งต่อข้อ (ผลสุ่มของ AI ต่างกันได้เล็กน้อย 1–2 ข้อ ไม่ใช่ค่าเฉลี่ยหลายรอบ)");
const md = L.join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
