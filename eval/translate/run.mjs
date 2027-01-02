/**
 * วัดตัวแปล 4 ตัวบนชุดเดียวกันด้วยโค้ดตัวจริง (src/server/translate/llm.ts) · Workers AI ผ่าน REST · โควตาฟรีเท่านั้น
 *   node --experimental-strip-types eval/translate/run.mjs <out_dir>
 * env: CF_AI_TOKEN · CLOUDFLARE_ACCOUNT_ID · เพดาน/จุดเริ่ม = plan.json + ตัวที่วัด (engines)
 * ผล: results.json (ทุกข้อ) · blind.json (สลับลำดับไม่บอกชื่อตัวแปล ไว้ให้คะแนนโดยไม่รู้ว่าใคร) · summary.md
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detectLang, protect } from "../../src/lib/translate-text.ts";
import { checkTranslation, ENGINES, translateOnce } from "../../src/server/translate/llm.ts";
import { CASES } from "./cases.mjs";

const OUT = process.argv[2] ?? "out";
const { CF_AI_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACC } = process.env;
if (!TOKEN || !ACC) {
  console.log("::error::ไม่มี secret CF_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID");
  process.exit(1);
}
// เพดาน 4,000 neurons ต่อวัน (UTC) รวมทุกชุดวัด → plan.json บอกว่ารอบนี้เริ่มข้อไหน ใช้ได้เท่าไร · ไม่จบ = วันถัดไปตั้ง start = next ของรอบก่อน
const PLAN = JSON.parse(readFileSync(new URL("./plan.json", import.meta.url), "utf8"));
const MAX = PLAN.max;
const engines = PLAN.engines ?? Object.keys(ENGINES);
mkdirSync(OUT, { recursive: true });

async function run(model, input) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/ai/run/${model}`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(30_000) });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.success !== false) return j?.result ?? j;
    if (i < 2 && (r.status === 429 || r.status >= 500)) await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
    else throw new Error(`${r.status} ${JSON.stringify(j?.errors ?? j)?.slice(0, 200)}`);
  }
}
let spent = 0;
const rows = CASES.map((c) => ({ ...c, out: {} }));
// สลับข้อในแต่ละตัวแปล: หมดเพดานกลางทาง = ทุกทิศยังได้วัดเท่า ๆ กัน
const jobs = [];
const order = rows.map((_, i) => i).sort((a, b) => ((a * 7919) % 1009) - ((b * 7919) % 1009));
const pos = new Map(order.map((i, k) => [rows[i], k]));
for (const i of order.slice(PLAN.start)) for (const e of engines) jobs.push([rows[i], e]);
let stopped = false;
let next = null;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let job; (job = jobs.shift()); ) {
      const [c, e] = job;
      if (spent >= MAX) {
        stopped = true;
        next = Math.min(next ?? Infinity, pos.get(c)); // ข้อแรกที่ยังไม่ครบทุกตัว
        return;
      }
      const t0 = Date.now();
      try {
        const r = await translateOnce(run, e, protect(c.text).text, detectLang(c.text), c.target);
        spent += r.neurons;
        c.out[e] = { text: r.text, neurons: r.neurons, ms: Date.now() - t0, bad: checkTranslation(c.text, r.text, c.target) };
      } catch (x) {
        c.out[e] = { error: String(x?.message ?? x).slice(0, 200) };
      }
    }
  }),
);
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
const table = engines.map((e) => {
  const ok = rows.map((r) => r.out[e]).filter((o) => o && !o.error);
  const n = ok.reduce((a, o) => a + o.neurons, 0) / (ok.length || 1);
  const bad = {};
  for (const o of ok) if (o.bad) bad[o.bad] = (bad[o.bad] ?? 0) + 1;
  return { engine: e, n: ok.length, errors: rows.filter((r) => r.out[e]?.error).length, rejected: bad, p50: q(ok.map((o) => o.ms), 0.5), p95: q(ok.map((o) => o.ms), 0.95), neurons: +n.toFixed(2), perDay: n ? Math.floor(10_000 / n) : 0 };
});
writeFileSync(join(OUT, "results.json"), JSON.stringify({ at: new Date().toISOString(), spent, stopped, next, table, rows }, null, 1));
writeFileSync(join(OUT, "blind.json"), JSON.stringify(rows.map((r, i) => ({ id: r.id, text: r.text, m: r.m, out: engines.map((_, k) => r.out[engines[(k + i) % engines.length]]?.text ?? null) })), null, 1));
const md = [`### แปล · ${rows.length} ข้อ · ใช้ ≈ ${spent.toFixed(0)} neurons${stopped ? ` · หยุดที่เพดาน รอบหน้าเริ่มข้อ ${next}` : ""}`, "| ตัวแปล | n | ล้ม | ตัวตรวจไม่ผ่าน | p50 ms | p95 ms | neurons/ข้อความ | ข้อความฟรี/วัน |", "| --- | --- | --- | --- | --- | --- | --- | --- |", ...table.map((t) => `| ${t.engine} | ${t.n} | ${t.errors} | ${JSON.stringify(t.rejected)} | ${t.p50} | ${t.p95} | ${t.neurons} | ${t.perDay} |`)].join("\n");
writeFileSync(join(OUT, "summary.md"), md);
console.log(md);
for (const e of engines) console.log(e, rows.find((r) => r.out[e]?.error)?.out[e].error ?? "ok");
// ผลเต็มลงล็อก (ข้อมูลสังเคราะห์) เผื่อโหลด artifact ไม่ได้
const { gzipSync } = await import("node:zlib");
const b64 = gzipSync(readFileSync(join(OUT, "results.json")), { level: 9 }).toString("base64");
for (let i = 0; i < b64.length; i += 8000) console.error(`@@${b64.slice(i, i + 8000)}`);
