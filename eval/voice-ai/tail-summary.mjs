// สรุปสาเหตุ error จริงจาก `wrangler tail --format json` + ต้นทุนรอบนี้ (ตัวนับ D1 ของ preview ก่อน/หลัง)
//   node tail-summary.mjs tail.jsonl before.json after.json <out_dir>
// ไม่เก็บ log ดิบ (มีแค่บัญชีทดสอบ) · เก็บเฉพาะข้อความ error ที่ตัดเหลือ 160 ตัว + จำนวน
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tailFile, beforeFile, afterFile, out] = process.argv.slice(2);
const counters = (f) => {
  try {
    const j = JSON.parse(readFileSync(f, "utf8"));
    return j?.[0]?.results?.[0] ?? null;
  } catch {
    return null;
  }
};
const b = counters(beforeFile);
const a = counters(afterFile);
const cost = b && a ? { claudeUsd: (a.cost_micro - b.cost_micro) / 1e6, neurons: Math.round((a.neurons - b.neurons) * 10) / 10 } : null;

// tail --format json = ออบเจ็กต์ JSON ต่อกัน (อาจขึ้นหลายบรรทัด) → แยกด้วยการนับวงเล็บ
const text = existsSync(tailFile) ? readFileSync(tailFile, "utf8") : "";
const events = [];
let depth = 0;
let start = -1;
let inStr = false;
for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (inStr) {
    if (c === "\\") i++;
    else if (c === '"') inStr = false;
    continue;
  }
  if (c === '"') inStr = true;
  else if (c === "{") {
    if (depth++ === 0) start = i;
  } else if (c === "}" && --depth === 0) {
    try {
      events.push(JSON.parse(text.slice(start, i + 1)));
    } catch {}
  }
}
const tally = {};
const bump = (k) => (tally[k] = (tally[k] ?? 0) + 1);
let status5xx = 0;
for (const e of events) {
  const path = (() => {
    try {
      return new URL(e.event?.request?.url ?? "").pathname;
    } catch {
      return "?";
    }
  })();
  if (e.outcome && e.outcome !== "ok") bump(`outcome:${e.outcome} ${path}`);
  if ((e.event?.response?.status ?? 0) >= 500) status5xx++;
  for (const x of e.exceptions ?? []) bump(`exception ${path}: ${String(x.name ?? "")} ${String(x.message ?? "").slice(0, 160)}`);
  for (const l of e.logs ?? []) if (l.level === "error" || l.level === "warn") bump(`${l.level} ${path}: ${JSON.stringify(l.message).slice(0, 160)}`);
}
const top = Object.entries(tally).sort((x, y) => y[1] - x[1]).slice(0, 30);
const summary = { events: events.length, status5xx, top, cost };
writeFileSync(join(out, "tail-summary.json"), JSON.stringify(summary, null, 1));
if (existsSync(join(out, "results.json"))) {
  const r = JSON.parse(readFileSync(join(out, "results.json"), "utf8"));
  r.workerLog = summary;
  writeFileSync(join(out, "results.json"), JSON.stringify(r));
}
console.log(`\n### log ของ Worker ระหว่างรอบ\nevent ${events.length} · 5xx ${status5xx} · ต้นทุนรอบนี้: ${cost ? `Claude $${cost.claudeUsd.toFixed(3)} · Workers AI ${cost.neurons} neurons (ตัวนับแอป)` : "อ่านตัวนับไม่ได้"}`);
console.log(top.length ? top.map(([k, n]) => `- ${n}× ${k}`).join("\n") : "- ไม่มี error/exception");
