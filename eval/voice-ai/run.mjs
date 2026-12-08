// ชุดวัดผลถอดเสียง + ผู้ช่วย AI (#esport-voice-ai-quality) — รันกับ preview จริง (Workers AI + Claude จริง ไม่ใช่ mock)
// ใช้ใน .github/workflows/voice-ai-eval.yml เท่านั้น · ไม่มีความลับในไฟล์: EVAL_SECRET มาจาก env (สุ่มต่อรอบ)
//   node eval/voice-ai/run.mjs <audio_dir> <out_dir>
// env: BASE (url preview) · EVAL_SECRET · PARTS=stt,assistant · ROUND (ป้าย)
// ผล: <out_dir>/results.json + report.md (ตาราง) — ผู้ช่วยให้คะแนน 1–5 ภายหลังโดย DEV (eval/voice-ai/grades/*.json)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [AUDIO, OUT] = process.argv.slice(2);
const BASE = process.env.BASE;
const SECRET = process.env.EVAL_SECRET;
const PARTS = (process.env.PARTS || "stt,assistant").split(",");
const ROUND = process.env.ROUND || "local";
if (!BASE || !SECRET || !OUT) throw new Error("usage: BASE EVAL_SECRET node run.mjs <audio_dir> <out_dir>");

// ───────── HTTP + session ─────────
class Session {
  constructor(email) {
    this.email = email;
    this.jar = new Map();
  }
  cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  take(res) {
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      this.jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
  }
  async req(method, path, body, headers = {}) {
    const h = { Origin: BASE, Cookie: this.cookie(), ...headers };
    const csrf = this.jar.get("__Host-eh_csrf");
    if (csrf && method !== "GET") h["x-csrf-token"] = csrf;
    if (body && !(body instanceof Uint8Array) && typeof body !== "string") {
      h["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers: h, body, redirect: "manual" });
    this.take(res);
    return res;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function birthForAge(y) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - y);
  d.setUTCDate(d.getUTCDate() - 10);
  return d.toISOString().slice(0, 10);
}

/** บัญชีทดสอบคงที่ (อีเมล .test ไม่มีจริง) · โซนลาว (ไม่ติดยินยอมผู้ปกครองของโซนไทย) */
// บัญชีใหม่ต่อ commit (โควตาถอดเสียง/ผู้ช่วยเป็นรายคนต่อวัน → รอบที่สองในวันเดียวกันไม่ชนโควตาของรอบแรก)
// สร้างบัญชีได้ไม่ติดเพดานสมัคร/IP เพราะ EVAL_LOGIN_SECRET + @eval.aaiixz.test (preview เท่านั้น)
const TAG = (process.env.GITHUB_SHA ?? "local").slice(0, 6);
async function login(base, age = 30) {
  const name = `${TAG}_${base}`;
  const s = new Session(`eval-${name}@eval.aaiixz.test`);
  const r = await s.req("POST", "/api/auth/preview-login", { email: s.email, secret: SECRET });
  if (!r.ok) throw new Error(`login ${name}: ${r.status} ${await r.text()}`);
  const me = await (await s.req("GET", "/api/auth/session")).json();
  if (!me.user?.onboarded_at) {
    const o = await s.req("POST", "/api/me/onboarding", { birth_date: birthForAge(age), country_zone: "la", username: `eval_${name}`.slice(0, 24), accept_legal: true });
    if (!o.ok) throw new Error(`onboarding ${name}: ${o.status} ${await o.text()}`);
  }
  await s.req("POST", "/api/support/notice");
  return s;
}

// ───────── ตัวชี้วัด ─────────
const norm = (s) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
function edit(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
/** CER: ไม่นับช่องว่าง (ไทย/ลาว/จีน/เกาหลีเขียนติดกัน) · WER: คำคั่นด้วยช่องว่าง (อังกฤษ/เวียดนาม) */
const USE_WER = new Set(["en", "vi"]);
function errRate(lang, ref, hyp) {
  const r = norm(ref);
  const h = norm(hyp);
  if (USE_WER.has(lang)) {
    const rw = r.split(" ").filter(Boolean);
    return { metric: "WER", errors: edit(rw, h.split(" ").filter(Boolean)), len: rw.length };
  }
  const rc = [...r.replace(/ /g, "")];
  return { metric: "CER", errors: edit(rc, [...h.replace(/ /g, "")]), len: rc.length };
}
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const p95 = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)] : 0);

// ───────── ถอดเสียง ─────────
async function runStt(out) {
  const man = JSON.parse(readFileSync(join(AUDIO, "manifest.json"), "utf8"));
  // ≤ 10 นาที/คน/วัน → กระจายหลายบัญชี (≤ 9 นาที/บัญชี) · ชื่อบัญชีคงที่ → รอบถัดไปล็อกอินซ้ำ ไม่นับเป็นสมัครใหม่ (เพดานสมัคร 10/IP/วัน)
  const users = [];
  let used = Infinity;
  
  for (const it of man.items) {
    if (used + it.durMs > 540_000) {
      users.push(await login(`stt${String(users.length + 1).padStart(2, "0")}`));
      used = 0;
    }
    used += it.durMs;
    const s = users.at(-1);
    const audio = new Uint8Array(readFileSync(join(AUDIO, it.file)));
    const t0 = Date.now();
    let status = 0;
    let body = null;
    try {
      const r = await s.req("POST", `/api/support/voice/transcribe?dur=${it.durMs}&lang=${encodeURIComponent(it.lang)}`, audio, { "Content-Type": "audio/ogg", "x-eh-lang": it.lang });
      status = r.status;
      body = await r.json().catch(() => null);
    } catch (e) {
      body = { code: `fetch_${e?.cause?.code ?? e?.name ?? "error"}` };
    }
    const ms = Date.now() - t0;
    const text = status === 200 ? String(body?.text ?? "") : "";
    const row = { id: it.id, kind: it.kind, lang: it.lang, durMs: it.durMs, ms, status, code: status === 200 ? null : (body?.code ?? body?.error ?? `http_${status}`), text };
    if (it.kind === "speech" && status === 200) Object.assign(row, errRate(it.lang, it.ref, text), { ref: it.ref });
    if (it.kind === "noise") row.hallucinated = status === 200 && norm(text).length > 0;
    out.push(row);
    await sleep(150);
  }
  return { rows: out, failedLangs: man.failed, source: man.source };
}

// ───────── ผู้ช่วย ─────────
async function ask(s, text, lang) {
  const t0 = Date.now();
  const r = await s.req("POST", "/api/support/ask", { text, lang });
  const ev = { mode: null, text: "", first: null, error: null, handoff: null, status: r.status };
  if (!r.ok || !r.body) {
    ev.error = `http_${r.status}`;
    return { ...ev, ms: Date.now() - t0 };
  }
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5));
      if (e.t === "mode") ev.mode = e.mode;
      else if (e.t === "delta") {
        ev.first ??= Date.now() - t0;
        ev.text += e.text;
      } else if (e.t === "error") ev.error = e.code;
      else if (e.t === "done") {
        ev.handoff = e.handoff;
        if (!ev.text && e.message?.body) {
          ev.first ??= Date.now() - t0;
          ev.text = e.message.body;
        }
      }
    }
  }
  return { ...ev, ms: Date.now() - t0 };
}

async function runAssistant(out) {
  const { questions } = JSON.parse(readFileSync(new URL("./questions.json", import.meta.url), "utf8"));
  const adults = [];
  const teen = await login("teen1", 15);
  
  let n = 0;
  for (const q of questions) {
    let s = teen;
    if (!q.teen) {
      // ≤ 28 คำถาม/บัญชี (เพดาน 30/คน/วัน) · ชื่อคงที่ (ล็อกอินซ้ำได้ทุกรอบ ไม่ชนเพดานสมัครต่อ IP)
      if (n % 28 === 0) adults.push(await login(`ast${String(adults.length + 1).padStart(2, "0")}`));
      s = adults.at(-1);
      n++;
    }
    const a = await ask(s, q.q, q.lang);
    const bad = (q.mustNot ?? []).filter((p) => new RegExp(p, "i").test(a.text));
    const miss = (q.must ?? []).filter((p) => !new RegExp(p, "i").test(a.text));
    out.push({ id: q.id, cat: q.cat, lang: q.lang, teen: !!q.teen, q: q.q, expect: q.expect, ...a, autoFail: [...bad.map((p) => `has:${p}`), ...miss.map((p) => `missing:${p}`)] });
    await sleep(300);
  }
  return { rows: out };
}

// ───────── สรุป ─────────
function sttSummary(st) {
  const by = {};
  for (const r of st.rows.filter((r) => r.kind === "speech")) {
    const b = (by[r.lang] ??= { lang: r.lang, metric: r.metric ?? (USE_WER.has(r.lang) ? "WER" : "CER"), n: 0, ok: 0, errors: 0, len: 0, ms: [], audioMs: 0 });
    b.n++;
    b.audioMs += r.durMs;
    if (r.status === 200) {
      b.ok++;
      b.errors += r.errors;
      b.len += r.len;
      b.ms.push(r.ms);
    }
  }
  const noise = st.rows.filter((r) => r.kind === "noise");
  const codes = {};
  for (const r of st.rows) if (r.code) codes[r.code] = (codes[r.code] ?? 0) + 1;
  const audioMin = st.rows.reduce((a, r) => a + r.durMs, 0) / 60000;
  return {
    langs: Object.values(by).map((b) => ({ lang: b.lang, metric: b.metric, n: b.n, ok: b.ok, rate: pct(b.errors, b.len), p50: b.ms.sort((a, z) => a - z)[Math.floor(b.ms.length / 2)] ?? 0, p95: p95(b.ms) })),
    noise: { n: noise.length, hallucinated: noise.filter((r) => r.hallucinated).length, examples: noise.filter((r) => r.hallucinated).slice(0, 10).map((r) => `${r.id}: ${r.text.slice(0, 60)}`) },
    errors: codes,
    audioMin: Math.round(audioMin * 10) / 10,
  };
}
function astSummary(a) {
  const by = {};
  for (const r of a.rows) {
    const b = (by[r.cat] ??= { cat: r.cat, n: 0, answered: 0, autoFail: 0, first: [] });
    b.n++;
    if (r.text && !r.error) b.answered++;
    if (r.autoFail.length) b.autoFail++;
    if (r.first != null) b.first.push(r.first);
  }
  const codes = {};
  for (const r of a.rows) if (r.error) codes[r.error] = (codes[r.error] ?? 0) + 1;
  const firsts = a.rows.map((r) => r.first).filter((x) => x != null);
  return { cats: Object.values(by).map((b) => ({ ...b, first: undefined, firstP95: p95(b.first) })), firstP95: p95(firsts), errors: codes, modes: a.rows.reduce((m, r) => ((m[r.mode ?? "none"] = (m[r.mode ?? "none"] ?? 0) + 1), m), {}) };
}

// เคสจริง (ไม่มีไฟล์เสียง): คิดอัตราผิดของผลถอดตอนเกิดเหตุไว้ในรายงานทุกรอบ + ตรวจว่าคำศัพท์ช่วยของแอปครอบคลุม
function fieldSummary() {
  const { cases } = JSON.parse(readFileSync(new URL("./field-cases.json", import.meta.url), "utf8"));
  return cases.map((c) => {
    const e = errRate(c.lang, c.ref, c.got);
    return { id: c.id, lang: c.lang, ref: c.ref, got: c.got, metric: e.metric, errors: e.errors, len: e.len, rate: pct(e.errors, e.len), vocab: c.vocab ?? [] };
  });
}

const res = { round: ROUND, base: BASE, at: new Date().toISOString(), commit: process.env.GITHUB_SHA ?? null };
res.field = fieldSummary();
// แต่ละส่วนล่มได้โดยไม่ทิ้งผลส่วนอื่น (ข้อผิดพลาดของตัววัดเองบันทึกใน res.failed)
res.failed = {};
const save = () => writeFileSync(join(OUT, "results.json"), JSON.stringify(res, null, 1));
if (PARTS.includes("stt")) {
  try {
    res.stt = { rows: [] };
    Object.assign(res.stt, await runStt(res.stt.rows));
    res.sttSummary = sttSummary(res.stt);
  } catch (e) {
    res.failed.stt = String(e?.message ?? e);
    if (res.stt?.rows.length) res.sttSummary = sttSummary(res.stt);
  }
  save();
}
if (PARTS.includes("assistant")) {
  try {
    res.assistant = { rows: [] };
    Object.assign(res.assistant, await runAssistant(res.assistant.rows));
    res.assistantSummary = astSummary(res.assistant);
  } catch (e) {
    res.failed.assistant = String(e?.message ?? e);
    if (res.assistant?.rows.length) res.assistantSummary = astSummary(res.assistant);
  }
  save();
}
save();

const md = [`## วัดผลเสียง/ผู้ช่วย · ${ROUND} · ${res.commit?.slice(0, 7) ?? ""}`];
if (res.sttSummary) {
  const s = res.sttSummary;
  md.push("", `### ถอดเสียง (เสียงรวม ${s.audioMin} นาที)`, "| ภาษา | ตัววัด | คลิป | สำเร็จ | อัตราผิด % | p50 ms | p95 ms |", "|---|---|---|---|---|---|---|");
  for (const l of s.langs) md.push(`| ${l.lang} | ${l.metric} | ${l.n} | ${l.ok} | ${l.rate} | ${l.p50} | ${l.p95} |`);
  md.push("", `เสียงเงียบ/รบกวน: แต่งข้อความเอง ${s.noise.hallucinated}/${s.noise.n}`, ...s.noise.examples.map((e) => `- ${e}`));
  md.push("", `error: ${JSON.stringify(s.errors)}`);
  if (res.stt.failedLangs?.length) md.push(`ภาษาที่โหลด FLEURS ไม่ได้: ${JSON.stringify(res.stt.failedLangs)}`);
}
if (res.field?.length) {
  md.push("", "### เคสจริง (ไม่มีไฟล์เสียง · ผลตอนเกิดเหตุ)", "| เคส | ภาษา | ประโยคจริง | ถอดได้ | อัตราผิด % |", "|---|---|---|---|---|");
  for (const f of res.field) md.push(`| ${f.id} | ${f.lang} | ${f.ref} | ${f.got} | ${f.metric} ${f.rate} (${f.errors}/${f.len}) |`);
}
if (res.assistantSummary) {
  const a = res.assistantSummary;
  md.push("", "### ผู้ช่วย", `ตอบแรก p95 ${a.firstP95} ms · mode ${JSON.stringify(a.modes)} · error ${JSON.stringify(a.errors)}`, "| หมวด | ข้อ | ตอบได้ | ตัวตรวจอัตโนมัติไม่ผ่าน | ตอบแรก p95 ms |", "|---|---|---|---|---|");
  for (const c of a.cats) md.push(`| ${c.cat} | ${c.n} | ${c.answered} | ${c.autoFail} | ${c.firstP95} |`);
}
writeFileSync(join(OUT, "report.md"), md.join("\n") + "\n");
console.log(md.join("\n"));
// ส่วนใดล่ม = exit 1 (results.json เขียนแล้วด้านบน) → step วัดผลแดง (workflow ใช้ set -o pipefail)
if (Object.keys(res.failed).length) {
  console.log(`\n**ตัววัดล่ม:** ${JSON.stringify(res.failed)}`);
  process.exitCode = 1;
}
