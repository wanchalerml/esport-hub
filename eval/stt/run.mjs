/**
 * #stt-room-accuracy: วัดถอดเสียงห้องแชท 3 แบบบนคลิปเดียวกัน — base (ที่ใช้อยู่) · hints (+ชื่อในห้อง+คำแอป) · refine-<ตัวเกลา> (+เกลา)
 *   node --experimental-strip-types eval/stt/run.mjs <audio_dir> <out_dir>
 * env: CF_AI_TOKEN · CLOUDFLARE_ACCOUNT_ID · MAX_NEURONS (4000) · REFINERS (gemma4,glm47)
 * เสียง: FLEURS (CC-BY-4.0) + เสียงสังเคราะห์ + เสียงรบกวน เท่านั้น · ไม่มีเสียงผู้ใช้
 * กติกา: คำช่วย/เกลาเปิดได้เมื่อ CER รวมดีขึ้น และข้อที่แย่ลงน้อยกว่าข้อที่ดีขึ้น และไม่แต่งชื่อขึ้นเอง
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runWhisper, sttTurboNeurons } from "../../src/server/translate/stt.ts";
import { editDistance, isHintEcho, joinHints, refineTranscript, ROOM_WORDS } from "../../src/server/translate/refine.ts";

const [AUDIO, OUT] = process.argv.slice(2);
const { CF_AI_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACC } = process.env;
if (!TOKEN || !ACC) {
  console.log("::error::ไม่มี secret CF_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID");
  process.exit(1);
}
const MAX = Number(process.env.MAX_NEURONS || 4000);
const REFINERS = (process.env.REFINERS || "gemma4,glm47").split(",");
mkdirSync(OUT, { recursive: true });
const man = JSON.parse(readFileSync(join(AUDIO, "manifest.json"), "utf8"));
async function run(model, input) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/ai/run/${model}`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(60_000) });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.success !== false) return j?.result ?? j;
    if (i < 2 && (r.status === 429 || r.status >= 500)) await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
    else throw new Error(`${r.status} ${JSON.stringify(j?.errors ?? j)?.slice(0, 200)}`);
  }
}
const env = { AI: { run } };
const NAMES = [...new Set(man.items.flatMap((i) => i.names))];
const norm = (s) => s.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "");
const words = (s) => s.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").split(/\s+/).filter(Boolean);
function wordEdits(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  a.forEach((x, i) => {
    const c = [i + 1];
    b.forEach((y, j) => (c[j + 1] = Math.min(p[j + 1] + 1, c[j] + 1, p[j] + (x === y ? 0 : 1))));
    p = c;
  });
  return p[b.length];
}
let spent = 0;
let stopped = false;
const rows = [];
const queue = [...man.items].sort((a, b) => a.id.split("-").pop().localeCompare(b.id.split("-").pop())); // สลับกลุ่ม: หมดเพดานแล้วยังได้ครบทุกกลุ่ม
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let it; (it = queue.shift()); ) {
    if (spent >= MAX) return void (stopped = true);
    const u8 = new Uint8Array(readFileSync(join(AUDIO, it.file)));
    const audio = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    // คลิป FLEURS ไม่มีชื่อคนในห้อง → ใส่ชื่อลวงของภาษาเดียวกัน (วัดว่าโมเดลไม่แต่งชื่อขึ้นเอง)
    const names = it.names.length ? it.names : (man.items.find((x) => x.lang === it.lang && x.names.length)?.names ?? []);
    const hints = joinHints([...names, ...(ROOM_WORDS[it.lang] ?? [])]);
    const out = {};
    const time = async (k, f) => {
      const t = Date.now();
      try {
        out[k] = { ...(await f()), ms: Date.now() - t };
      } catch (e) {
        out[k] = { error: String(e?.message ?? e).slice(0, 200) };
      }
    };
    const stt = (prompt) => async () => {
      const text = await runWhisper(env, audio, { lang: it.lang, prompt, strict: true });
      const neurons = sttTurboNeurons(it.durMs / 1000);
      spent += neurons;
      return { text: prompt && isHintEcho(text, prompt) ? "" : text, neurons };
    };
    await time("base", stt());
    await time("hints", stt(hints));
    for (const r of REFINERS)
      for (const from of ["base", "hints"])
        if (out[from]?.text)
          await time(`${from}+${r}`, async () => {
            const x = await refineTranscript(run, out[from].text, it.lang, from === "hints" ? hints : "", r);
            spent += x.neurons;
            return { text: x.text ?? out[from].text, note: x.note, neurons: x.neurons };
          });
        else out[`${from}+${r}`] = out[from];
    rows.push({ id: it.id, group: it.group, lang: it.lang, ref: it.ref, durMs: it.durMs, out });
  }
}));
rows.sort((a, b) => a.id.localeCompare(b.id));
const VAR = ["base", "hints", ...REFINERS.flatMap((r) => [`base+${r}`, `hints+${r}`])];
const ce = (r, v) => editDistance(norm(r.ref), norm(r.out[v].text));
const invented = (r, v) => NAMES.filter((n) => norm(r.out[v].text).includes(norm(n)) && !norm(r.ref).includes(norm(n))).length;
const table = [];
for (const group of ["voice", "assistant"]) for (const lang of ["th", "lo", "vi"]) {
  const rs = rows.filter((r) => r.group === group && r.lang === lang && VAR.every((v) => r.out[v]?.text !== undefined));
  if (!rs.length) continue;
  for (const v of VAR) {
    const from = v.includes("+") ? v.split("+")[0] : "base";
    const sum = (f) => rs.reduce((a, r) => a + f(r), 0);
    table.push({ group, lang, v, n: rs.length, cer: +(100 * sum((r) => ce(r, v)) / sum((r) => norm(r.ref).length)).toFixed(1), wer: +(100 * sum((r) => wordEdits(words(r.ref), words(r.out[v].text))) / sum((r) => words(r.ref).length)).toFixed(1), better: rs.filter((r) => ce(r, v) < ce(r, from)).length, worse: rs.filter((r) => ce(r, v) > ce(r, from)).length, invented: sum((r) => invented(r, v)), neurons: +(sum((r) => r.out[v].neurons) / rs.length).toFixed(2), p50: rs.map((r) => r.out[v].ms).sort((a, b) => a - b)[rs.length >> 1] });
  }
}
const noise = rows.filter((r) => r.group === "noise").map((r) => `- ${r.id}: ${VAR.slice(0, 2).map((v) => `${v}=${JSON.stringify(r.out[v]?.text ?? r.out[v]?.error)}`).join(" · ")}`);
const errs = rows.flatMap((r) => Object.values(r.out).map((o) => o.error).filter(Boolean));
const md = [`### ถอดเสียงห้องแชท · ${rows.length}/${man.items.length} คลิป · ≈ ${spent.toFixed(0)} neurons${stopped ? " · หยุดที่เพดาน" : ""} · error ${errs.length}${errs[0] ? ` (${errs[0]})` : ""} · โหลดไม่ได้ ${JSON.stringify(man.failed)}`, "ดีขึ้น/แย่ลง: hints เทียบ base · แบบที่มีเกลา เทียบก่อนเกลา · WER ไทย/ลาวไม่เว้นวรรค ใช้ CER เป็นหลัก", "| กลุ่ม | ภาษา | แบบ | n | CER % | WER % | ดีขึ้น | แย่ลง | แต่งชื่อ | neurons | p50 ms |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...table.map((t) => `| ${Object.values(t).join(" | ")} |`), "", "เงียบ/รบกวน (ควรว่าง):", ...noise].join("\n");
writeFileSync(join(OUT, "results.json"), JSON.stringify({ at: new Date().toISOString(), spent, stopped, table, rows }, null, 1));
writeFileSync(join(OUT, "summary.md"), md);
console.log(md);
// ผลเต็มลงล็อก (เสียง/ข้อความสังเคราะห์และชุดสาธารณะ) เผื่อโหลด artifact ไม่ได้
const { gzipSync } = await import("node:zlib");
const b64 = gzipSync(readFileSync(join(OUT, "results.json")), { level: 9 }).toString("base64");
for (let i = 0; i < b64.length; i += 8000) console.error(`@@${b64.slice(i, i + 8000)}`);
