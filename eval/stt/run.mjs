// วัดผลถอดเสียง (#stt-accuracy) — เรียก Workers AI ตรงผ่าน REST ด้วยโมดูลกลางตัวจริง (src/server/translate/stt.ts)
// รัน: node --experimental-strip-types eval/stt/run.mjs <audio_dir> <out_dir>
// env: CLOUDFLARE_API_TOKEN · CLOUDFLARE_ACCOUNT_ID · MAX_NEURONS (เพดานรอบนี้ · ค่าเริ่ม 4000) · VARIANTS (legacy,turbo,free,refine)
// ไม่พิมพ์ token · ผลเป็นข้อความจาก FLEURS/เสียงสังเคราะห์เท่านั้น (ไม่มีข้อมูลผู้ใช้)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { editDistance, refineTranscript, sttNeurons, sttTurboNeurons, transcribe } from "../../src/server/translate/stt.ts";

const [AUDIO, OUT] = process.argv.slice(2);
const ACC = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const MAX_NEURONS = Number(process.env.MAX_NEURONS || 4000);
const VARIANTS = (process.env.VARIANTS || "legacy,turbo,free,refine").split(",");
if (!ACC || !TOKEN) throw new Error("missing CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN");
mkdirSync(OUT, { recursive: true });
const manifest = JSON.parse(readFileSync(join(AUDIO, "manifest.json"), "utf8"));
const items = manifest.items;

let spent = 0; // neurons (ประมาณจากราคาประกาศ)
/** Workers AI REST · ลองซ้ำ 1 ครั้งเมื่อ 429/5xx */
async function run(model, input) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/ai/run/${model}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.success !== false) return j?.result ?? j;
    const msg = `${r.status} ${JSON.stringify(j?.errors ?? j)?.slice(0, 200)}`;
    if (attempt === 0 && (r.status === 429 || r.status >= 500)) {
      await new Promise((res) => setTimeout(res, 1500));
      continue;
    }
    throw new Error(msg);
  }
}

// ── ตัววัด ────────────────────────────────────────────────────────────────
const norm = (s) => s.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
const chars = (s) => norm(s).replace(/\s+/g, "");
const words = (s) => norm(s).split(" ").filter(Boolean);
function wordEdits(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const score = (ref, hyp) => ({ ce: editDistance(chars(ref), chars(hyp)), cn: chars(ref).length, we: wordEdits(words(ref), words(hyp)), wn: words(ref).length });

// ── ทดสอบสิทธิ์ token ก่อน (1 คลิปสั้นสุด) ────────────────────────────────
const probe = [...items].sort((a, b) => a.durMs - b.durMs)[0];
try {
  await transcribe(run, new Uint8Array(readFileSync(join(AUDIO, probe.file))), probe.durMs / 1000, { lang: "th", variant: "turbo" });
  spent += sttTurboNeurons(probe.durMs / 1000);
} catch (e) {
  console.log(`::error::เรียก Workers AI ไม่ได้ (${String(e.message).slice(0, 160)}) — token ไม่มีสิทธิ์ Workers AI (ใส่ secret CF_AI_TOKEN)`);
  process.exit(2);
}

// ── วัด ─────────────────────────────────────────────────────────────────────
const est = { legacy: (s) => sttNeurons(s), turbo: (s) => sttTurboNeurons(s), free: (s) => sttTurboNeurons(s), refine: () => 4 };
const rows = [];
let stopped = null;
async function one(it) {
  const audio = new Uint8Array(readFileSync(join(AUDIO, it.file)));
  const sec = it.durMs / 1000;
  const hints = { names: it.names };
  const row = { id: it.id, group: it.group, lang: it.lang, ref: it.ref, durMs: it.durMs, out: {} };
  for (const v of VARIANTS) {
    if (spent + (est[v] ?? est.turbo)(sec) > MAX_NEURONS) {
      stopped ??= `เพดาน ${MAX_NEURONS} neurons`;
      break;
    }
    const t0 = Date.now();
    try {
      if (v === "refine") {
        const raw = row.out.free?.text;
        if (raw == null) continue;
        const fix = raw ? await refineTranscript(run, raw, it.lang, hints) : { text: null, note: "empty", neurons: 0 };
        spent += fix.neurons;
        row.out.refine = { text: fix.text ?? raw, note: fix.note, ms: Date.now() - t0, neurons: fix.neurons };
      } else {
        const r = await transcribe(run, audio, sec, { lang: it.lang, variant: v, hints });
        spent += r.neurons;
        row.out[v] = { text: r.text, ms: Date.now() - t0, neurons: r.neurons };
      }
    } catch (e) {
      row.out[v] = { error: String(e.message).slice(0, 200), ms: Date.now() - t0, neurons: 0 };
    }
  }
  rows.push(row);
}
const queue = [...items];
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length && !stopped) await one(queue.shift());
}));
rows.sort((a, b) => a.id.localeCompare(b.id));

// ── สรุป ────────────────────────────────────────────────────────────────────
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) : "–");
const pctl = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] : 0);
const groups = [];
for (const group of ["voice", "assistant"]) for (const lang of ["th", "lo", "vi"]) groups.push({ group, lang });
const table = [];
for (const { group, lang } of groups) {
  const rs = rows.filter((r) => r.group === group && r.lang === lang);
  if (!rs.length) continue;
  for (const v of VARIANTS) {
    const ok = rs.filter((r) => r.out[v] && !r.out[v].error);
    const s = ok.reduce((a, r) => {
      const x = score(r.ref, r.out[v].text);
      return { ce: a.ce + x.ce, cn: a.cn + x.cn, we: a.we + x.we, wn: a.wn + x.wn };
    }, { ce: 0, cn: 0, we: 0, wn: 0 });
    const ms = ok.map((r) => r.out[v].ms + (v === "refine" ? (r.out.free?.ms ?? 0) : 0));
    const audioMin = ok.reduce((a, r) => a + r.durMs, 0) / 60000;
    const neurons = ok.reduce((a, r) => a + (r.out[v].neurons ?? 0) + (v === "refine" ? (r.out.free?.neurons ?? 0) : 0), 0);
    const better = v === "refine" ? ok.filter((r) => score(r.ref, r.out.refine.text).ce < score(r.ref, r.out.free.text).ce).length : null;
    const worse = v === "refine" ? ok.filter((r) => score(r.ref, r.out.refine.text).ce > score(r.ref, r.out.free.text).ce).length : null;
    const accepted = v === "refine" ? ok.filter((r) => r.out.refine.note === "accepted").length : null;
    table.push({
      group, lang, variant: v, n: ok.length, errors: rs.length - ok.length,
      cer: pct(s.ce, s.cn), wer: lang === "vi" ? pct(s.we, s.wn) : "–",
      p50: pctl(ms, 0.5), p95: pctl(ms, 0.95),
      usdPer1000Min: audioMin ? ((neurons / audioMin) * 1000 * 0.011 / 1000).toFixed(2) : "–",
      accepted, better, worse,
    });
  }
}
const noise = rows.filter((r) => r.group === "noise").map((r) => ({ id: r.id, ...Object.fromEntries(VARIANTS.map((v) => [v, r.out[v]?.text ?? r.out[v]?.error ?? null])) }));

const md = [
  `## ผลวัดถอดเสียง (#stt-accuracy) · ${new Date().toISOString()}`,
  `คลิป ${rows.length}/${items.length} · ใช้ไป ≈ ${spent.toFixed(0)} neurons${stopped ? ` · หยุดที่${stopped}` : ""} · ชุดที่โหลดไม่ได้: ${JSON.stringify(manifest.failed)}`,
  "",
  "| กลุ่ม | ภาษา | แบบ | n | err | CER % | WER % | p50 ms | p95 ms | $/1,000 นาที | เกลารับ | ดีขึ้น | แย่ลง |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...table.map((t) => `| ${t.group} | ${t.lang} | ${t.variant} | ${t.n} | ${t.errors} | ${t.cer} | ${t.wer} | ${t.p50} | ${t.p95} | ${t.usdPer1000Min} | ${t.accepted ?? ""} | ${t.better ?? ""} | ${t.worse ?? ""} |`),
  "",
  "เสียงเงียบ/รบกวน (ควรว่างทุกช่อง):",
  ...noise.map((n) => `- ${n.id}: ${VARIANTS.map((v) => `${v}=${JSON.stringify(n[v])}`).join(" · ")}`),
  "",
  "หมายเหตุ: voice = FLEURS (คนอ่านจริง) · assistant = เสียงสังเคราะห์ edge-tts + เสียงห้อง (ใช้เทียบแบบต่อแบบ) · เวลาวัดจาก runner GitHub (รวมเครือข่ายไป Cloudflare) · $ คิดจากราคาประกาศ $0.011/1,000 neurons",
].join("\n");
writeFileSync(join(OUT, "results.json"), JSON.stringify({ spent, stopped, table, noise, rows }, null, 1));
writeFileSync(join(OUT, "summary.md"), md);
console.log(md);
