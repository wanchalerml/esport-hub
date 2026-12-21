#!/usr/bin/env node
// #tuneup-baseline-chat (#platform-tuneup Wave 1 · Kelvin ac5 21 ธ.ค.): ตัวเลขฐานที่ PR tune-up ถัดไปต้องเทียบ
// สเปกเดียวกับ arena-superapp scripts/perf-baseline.mjs (main acacb06f) ปรับให้เข้ากับ Next.js + opennext ของแชท
// อ่านอย่างเดียว: Worker ในเครื่อง (wrangler dev + D1 ในเครื่อง · ค่าปลอมของ e2e) · ไฟล์ใน git · GitHub API (เฉพาะเมื่อมี GH_TOKEN
// ของ workflow เอง ไม่ใช่ secret ที่เก็บไว้) · ไม่แตะ Cloudflare จริง
//   node scripts/perf-baseline.mjs [--out perf] [--runs 3] [--no-build] [--skip lighthouse,knip,jscpd,depcheck,github] · --render r.json
// เขียน perf/baseline-YYYYMMDD.json + .md แล้วพิมพ์ JSON 1 บรรทัด (notice ของ CI) · json มีแต่รหัส/ตัวเลข ไม่มีข้อมูลผู้ใช้
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, statSync, readdirSync, rmSync, existsSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { request } from "node:https";
import { join } from "node:path";
import { tmpdir } from "node:os";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg("out", "perf");
const RUNS = Number(arg("runs", "3"));
const SKIP = new Set(String(arg("skip", "")).split(",").filter(Boolean));
const BUILD = !process.argv.includes("--no-build");
const PORT = 8797;
const BASE = `https://localhost:${PORT}`;
// ค่าปลอมของ e2e ในเครื่อง (playwright.config.ts) — ไม่ใช่ secret · ใช้ล็อกอินบัญชีทดสอบบน Worker ในเครื่องเท่านั้น
const PREVIEW_SECRET = "e2e-preview-login-dummy-not-a-secret";
const ACCOUNTS = JSON.parse(readFileSync("e2e/fixtures/preview-accounts.json", "utf8")).accounts;
// 5 หน้าหลัก: หน้าล็อกอิน (สาธารณะ) + หน้าแรก · เพื่อน · ห้องแชท DM · ตั้งค่า (ล็อกอินบัญชีทดสอบ A)
const PAGES = [
  { page: "/chat/login", route: "/login/page", auth: false },
  { page: "/chat/home", route: "/home/page", auth: true },
  { page: "/chat/friends", route: "/friends/page", auth: true },
  { page: "/chat/c/<dm>", route: "/c/[room]/page", auth: true },
  { page: "/chat/settings", route: "/settings/page", auth: true },
];
const VERS = { lighthouse: "12.8.2", knip: "5.88.1", jscpd: "4.3.0", depcheck: "1.4.7" };
const kb = (n) => (n == null ? null : Math.round(n / 102.4) / 10);
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"], ...opts });
const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
const noProxy = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", WRANGLER_SEND_METRICS: "false" };
const err = (e) => String(e?.message ?? e).split("\n")[0].slice(0, 120);

/** JS/CSS ฝั่งเบราว์เซอร์ (.open-next/assets/chat/_next/static) + first-load JS ต่อหน้า (app-build-manifest) + Worker (wrangler dry run) */
function bundle() {
  const STATIC = ".open-next/assets/chat/_next/static";
  const NEXT = ".open-next/assets/chat/_next/";
  const size = (f) => { const b = readFileSync(f); return { raw: b.length, gz: gzipSync(b, { level: 9 }).length, br: brotliCompressSync(b).length }; };
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const files = walk(STATIC).filter((f) => /\.(js|css)$/.test(f)).map((f) => ({ f, ...size(f) }));
  const sum = (list, k) => list.reduce((s, x) => s + x[k], 0);
  const js = files.filter((x) => x.f.endsWith(".js"));
  const css = files.filter((x) => x.f.endsWith(".css"));
  const client = { jsFiles: js.length, jsKb: kb(sum(js, "raw")), jsGzipKb: kb(sum(js, "gz")), jsBrKb: kb(sum(js, "br")), cssFiles: css.length, cssKb: kb(sum(css, "raw")), cssGzipKb: kb(sum(css, "gz")) };
  // first-load ต่อหน้า = layout + หน้า (chunks ไม่ซ้ำ) ตาม .next/app-build-manifest.json
  const man = tryJson(existsSync(".next/app-build-manifest.json") ? readFileSync(".next/app-build-manifest.json", "utf8") : "")?.pages ?? {};
  const pages = PAGES.map(({ page, route }) => {
    const chunks = [...new Set([...(man["/layout"] ?? []), ...(man[route] ?? [])])].filter((c) => c.endsWith(".js") && existsSync(NEXT + c));
    const s = chunks.map((c) => size(NEXT + c));
    return { page, route, chunks: chunks.length, kb: kb(sum(s, "raw")), gzipKb: kb(sum(s, "gz")) };
  });
  const top = js.sort((a, b) => b.raw - a.raw).slice(0, 8).map((x) => ({ file: x.f.slice(STATIC.length + 1), kb: kb(x.raw), gzipKb: kb(x.gz) }));
  let worker = null;
  try {
    const out = join(tmpdir(), "perf-worker");
    rmSync(out, { recursive: true, force: true });
    sh("node", ["scripts/wrangler-local.mjs"]);
    sh("npx", ["wrangler", "deploy", "--dry-run", "--config", "wrangler.local.jsonc", "--outdir", out], { env: noProxy });
    const b = Buffer.concat(walk(out).filter((f) => /\.(js|mjs)$/.test(f)).map((f) => readFileSync(f)));
    worker = { kb: kb(b.length), gzipKb: kb(gzipSync(b, { level: 9 }).length) };
  } catch (e) { worker = { error: err(e) }; }
  return { client, pages, top, worker };
}

/** ไฟล์ใน git > 1 MB · ขนาดที่ track · public/ (สื่อ) */
function gitFiles() {
  const list = sh("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
  let total = 0, pub = 0, pubN = 0;
  const big = [];
  for (const f of list) {
    let s = 0;
    try { s = statSync(f).size; } catch { continue; }
    total += s;
    if (f.startsWith("public/")) { pub += s; pubN++; }
    if (s > 1 << 20) big.push({ file: f, mb: Math.round(s / 104857.6) / 10 });
  }
  big.sort((a, b) => b.mb - a.mb);
  const mb = (n) => Math.round(n / 104857.6) / 10;
  return { files: list.length, trackedMb: mb(total), public: { files: pubN, mb: mb(pub) }, over1Mb: big };
}

function knip() {
  const r = tryJson(sh("npx", ["-y", `knip@${VERS.knip}`, "--reporter", "json", "--no-exit-code", "--no-progress"], { env: noProxy }));
  if (!r) return { error: "no json" };
  const n = (k) => (r.issues || []).reduce((s, i) => s + (Array.isArray(i[k]) ? i[k].length : Object.keys(i[k] || {}).length), 0);
  return { unusedFiles: (r.files || []).length, unusedExports: n("exports"), unusedTypes: n("types"), unusedDeps: n("dependencies") + n("devDependencies"), unlisted: n("unlisted"), list: (r.files || []).slice(0, 30) };
}

function jscpd() {
  const out = join(tmpdir(), "perf-jscpd");
  rmSync(out, { recursive: true, force: true });
  try { sh("npx", ["-y", `jscpd@${VERS.jscpd}`, "src", "scripts", "--reporters", "json", "--output", out, "--silent", "--min-tokens", "50"], { env: noProxy }); } catch { /* เกินเกณฑ์ = exit 1 */ }
  const r = tryJson(existsSync(join(out, "jscpd-report.json")) ? readFileSync(join(out, "jscpd-report.json"), "utf8") : "");
  const t = r?.statistics?.total;
  return t ? { clones: t.clones, duplicatedLines: t.duplicatedLines, lines: t.lines, percent: Math.round(t.percentage * 100) / 100 } : { error: "no report" };
}

function depcheck() {
  let raw = "";
  try { raw = sh("npx", ["-y", `depcheck@${VERS.depcheck}`, "--json", "--ignores=@cloudflare/workers-types,@types/*,eslint-config-next,@eslint/eslintrc"]); } catch (e) { raw = e.stdout || ""; }
  const r = tryJson(raw);
  return r ? { unused: r.dependencies.length, unusedDev: r.devDependencies.length, unusedList: [...r.dependencies, ...r.devDependencies], missing: Object.keys(r.missing || {}) } : { error: "no json" };
}

/** HTTPS ไป Worker ในเครื่อง (ใบรับรองของ wrangler dev ลงชื่อเอง · เฉพาะ localhost) */
function local(method, path, { body, cookie } = {}) {
  return new Promise((res, rej) => {
    const data = body ? JSON.stringify(body) : null;
    const q = request(`${BASE}${path}`, { method, rejectUnauthorized: false, headers: { Origin: BASE, ...(data ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) } }, (r) => {
      let t = "";
      r.on("data", (c) => (t += c));
      r.on("end", () => res({ status: r.statusCode, cookies: (r.headers["set-cookie"] || []).map((c) => c.split(";")[0]), text: t }));
    });
    q.on("error", rej);
    q.setTimeout(20_000, () => q.destroy(new Error("timeout")));
    if (data) q.write(data);
    q.end();
  });
}
const wait = async (path, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if ((await local("GET", path)).status === 200) return true; } catch { /* ยังไม่ขึ้น */ } await new Promise((r) => setTimeout(r, 1000)); } return false; };

/** ล็อกอินบัญชีทดสอบ B แล้ว A (เพื่อนกันอัตโนมัติ) → cookie ของ A + ห้อง DM A–B */
async function signIn() {
  const login = (a) => local("POST", "/chat/api/auth/preview-login", { body: { email: a.email, secret: PREVIEW_SECRET } });
  await login(ACCOUNTS[1]);
  const a = await login(ACCOUNTS[0]);
  if (a.status !== 200) throw new Error(`preview-login ${a.status}`);
  const cookie = a.cookies.join("; ");
  const csrf = a.cookies.find((c) => c.startsWith("__Host-eh_csrf="))?.split("=")[1];
  const fr = tryJson((await local("GET", "/chat/api/friends", { cookie })).text);
  const b = fr?.friends?.find((f) => f.username === ACCOUNTS[1].username);
  if (!b) throw new Error("no friend");
  const dm = await new Promise((res, rej) => {
    const data = JSON.stringify({ user_id: b.id });
    const q = request(`${BASE}/chat/api/dms`, { method: "POST", rejectUnauthorized: false, headers: { Origin: BASE, cookie, "x-csrf-token": csrf, "content-type": "application/json" } }, (r) => { let t = ""; r.on("data", (c) => (t += c)); r.on("end", () => res(tryJson(t))); });
    q.on("error", rej);
    q.write(data);
    q.end();
  });
  if (!dm?.id) throw new Error("no dm");
  return { cookie, room: `dm:${dm.id}` };
}

/** Lighthouse มือถือ (ค่าเริ่มต้น: Moto G Power จำลอง · 4G ช้า) บน Worker ในเครื่อง — build เดียวกันทุก PR จึงเทียบก่อน/หลังได้ */
async function lighthouse() {
  const { chromium } = await import("@playwright/test");
  const chrome = process.env.CHROME_PATH || chromium.executablePath();
  const store = ".perf/d1";
  rmSync(".perf", { recursive: true, force: true });
  mkdirSync(".perf", { recursive: true });
  sh("node", ["scripts/wrangler-local.mjs"]);
  sh("npx", ["wrangler", "d1", "migrations", "apply", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", store], { env: noProxy });
  const kid = spawn("npx", ["wrangler", "dev", "--config", "wrangler.local.jsonc", "--port", String(PORT), "--inspector-port", String(PORT + 1000), "--persist-to", store,
    "--local-protocol", "https", "--var", "AI_MOCK:1", "--var", "SFU_MOCK:1", "--var", `PREVIEW_LOGIN_SECRET:${PREVIEW_SECRET}`, "--var", "ROOT_API:0", "--log-level", "warn"],
  { env: noProxy, stdio: "ignore", detached: true });
  try {
    if (!(await wait("/chat/login", 180_000))) return { error: "worker did not start" };
    const s = await signIn();
    const pages = [];
    for (const { page, auth } of PAGES) {
      const url = `${BASE}${page.replace("<dm>", encodeURIComponent(s.room))}`;
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        const f = join(tmpdir(), `lh-${i}.json`);
        try {
          sh("npx", ["-y", `lighthouse@${VERS.lighthouse}`, url, "--only-categories=performance", "--output=json", `--output-path=${f}`, "--quiet", `--chrome-path=${chrome}`,
            "--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --ignore-certificate-errors",
            ...(auth ? [`--extra-headers=${JSON.stringify({ Cookie: `${s.cookie}; lang=th` })}`] : [`--extra-headers=${JSON.stringify({ Cookie: "lang=th" })}`])],
          { env: { ...noProxy, CHROME_PATH: chrome }, timeout: 180_000 });
          const r = JSON.parse(readFileSync(f, "utf8"));
          const items = r.audits["network-requests"]?.details?.items || [];
          const js = items.filter((x) => x.resourceType === "Script").reduce((t, x) => t + (x.transferSize || 0), 0);
          const final = new URL(r.finalDisplayedUrl || r.finalUrl || url).pathname;
          runs.push({ score: Math.round((r.categories.performance.score ?? 0) * 100), lcpMs: Math.round(r.audits["largest-contentful-paint"].numericValue),
            fcpMs: Math.round(r.audits["first-contentful-paint"].numericValue), cls: Math.round(r.audits["cumulative-layout-shift"].numericValue * 1000) / 1000,
            tbtMs: Math.round(r.audits["total-blocking-time"].numericValue), jsKb: kb(js), totalKb: kb(r.audits["total-byte-weight"].numericValue), requests: items.length,
            redirected: !final.startsWith(page.split("<")[0].replace(/\/$/, "")) });
        } catch (e) { runs.push({ error: (String(e.stderr || "").trim().split("\n").filter((l) => /error|Error|NO_/.test(l)).pop() || err(e)).slice(0, 160) }); }
      }
      const ok = runs.filter((r) => !r.error);
      const m = (k) => median(ok.map((r) => r[k]));
      pages.push({ page, runs: ok.length, score: m("score"), lcpMs: m("lcpMs"), fcpMs: m("fcpMs"), cls: m("cls"), tbtMs: m("tbtMs"), jsKb: m("jsKb"), totalKb: m("totalKb"), requests: m("requests"),
        ...(ok.some((r) => r.redirected) ? { redirected: true } : {}), ...(ok.length ? {} : { error: runs[0]?.error }) });
    }
    return { tool: `lighthouse ${VERS.lighthouse} (mobile, simulated throttling, median of ${RUNS})`, server: "local wrangler dev (D1 ในเครื่อง · บัญชีทดสอบ preview)", pages };
  } catch (e) {
    return { error: err(e) };
  } finally {
    try { if (kid.pid) process.kill(-kid.pid, "SIGTERM"); } catch { /* จบแล้ว */ }
  }
}

/** เวลา CI (รอบเขียวล่าสุด) — GitHub API อ่านอย่างเดียว · ต้องมี GH_TOKEN (token ของ workflow เอง) หรือ gh CLI */
async function github() {
  const token = process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || "wanchalerml/esport-hub";
  let gh = false;
  try { sh("gh", ["--version"]); gh = true; } catch { /* ไม่มี gh */ }
  if (!token && !gh) return { error: "no GH_TOKEN and no gh CLI" };
  const api = async (p) => {
    if (token) {
      const r = await fetch(`https://api.github.com/repos/${repo}/${p}`, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } });
      if (r.ok) return r.json();
    }
    try { return JSON.parse(sh("gh", ["api", `repos/${repo}/${p}`])); } catch { throw new Error(`GitHub API ${p}`); }
  };
  const out = {};
  const mins = (j) => Math.round(((new Date(j.completed_at) - new Date(j.started_at)) / 60000) * 10) / 10;
  for (const [wf, job] of [["ci.yml", "check"], ["ci.yml", "e2e"], ["deploy-preview.yml", "deploy"], ["deploy-production.yml", "deploy"]]) {
    const runs = (await api(`actions/workflows/${wf}/runs?status=success&per_page=10`)).workflow_runs || [];
    const t = [];
    for (const r of runs) {
      const j = ((await api(`actions/runs/${r.id}/jobs`)).jobs || []).find((x) => x.name === job && x.conclusion === "success");
      if (j) t.push(mins(j));
    }
    out[`${wf.replace(".yml", "")}/${job}`] = { runs: t.length, medianMin: median(t), maxMin: t.length ? Math.max(...t) : null };
  }
  return out;
}

function md(r) {
  const L = [`# Chat baseline ${r.date} (#tuneup-baseline-chat)`, "", `commit \`${r.commit}\` · ${r.machine} · build ${r.buildSeconds ?? "—"} s · ${r.lighthouse?.tool || ""}`, ""];
  if (r.lighthouse?.pages) {
    L.push("## หน้า (Lighthouse มือถือ · Worker ในเครื่อง)", "", "| page | score | LCP ms | FCP ms | TBT ms | CLS | JS KB | total KB | requests |", "|---|---|---|---|---|---|---|---|---|");
    for (const p of r.lighthouse.pages) L.push(`| ${p.page}${p.redirected ? " (redirect)" : ""} | ${p.score ?? "—"} | ${p.lcpMs ?? "—"} | ${p.fcpMs ?? "—"} | ${p.tbtMs ?? "—"} | ${p.cls ?? "—"} | ${p.jsKb ?? "—"} | ${p.totalKb ?? "—"} | ${p.requests ?? "—"} |`);
    L.push("");
  } else if (r.lighthouse?.error) L.push(`Lighthouse: ${r.lighthouse.error}`, "");
  const b = r.bundle;
  if (b) {
    L.push("## Bundle", "", `client JS ${b.client.jsFiles} ไฟล์: ${b.client.jsKb} KB raw · ${b.client.jsGzipKb} KB gzip · ${b.client.jsBrKb} KB brotli · CSS ${b.client.cssKb} KB (${b.client.cssGzipKb} KB gzip) · Worker: ${b.worker?.kb ?? "—"} KB (${b.worker?.gzipKb ?? "—"} KB gzip)${b.worker?.error ? ` · ${b.worker.error}` : ""}`, "",
      "| page (first-load JS) | chunks | KB | gzip |", "|---|---|---|---|", ...b.pages.map((p) => `| ${p.page} | ${p.chunks} | ${p.kb} | ${p.gzipKb} |`), "",
      "| chunk ใหญ่สุด | KB | gzip |", "|---|---|---|", ...b.top.map((f) => `| ${f.file} | ${f.kb} | ${f.gzipKb} |`), "");
  }
  const g = r.git;
  L.push("## Repo", "", `${g.files} ไฟล์ · ${g.trackedMb} MB · public/ ${g.public.files} ไฟล์ ${g.public.mb} MB · ไฟล์ > 1 MB: ${g.over1Mb.length}`, ...g.over1Mb.map((f) => `- ${f.file} — ${f.mb} MB`), "");
  L.push("## Code", "", `knip: ${JSON.stringify(r.knip && { ...r.knip, list: undefined })}`, `jscpd: ${JSON.stringify(r.jscpd)}`, `depcheck: ${JSON.stringify(r.depcheck)}`, "");
  if (r.github && !r.github.error) {
    L.push("## CI (GitHub API · รอบเขียวล่าสุด ≤ 10)", "");
    for (const [k, v] of Object.entries(r.github)) L.push(`- ${k}: median ${v.medianMin} min · max ${v.maxMin} min (${v.runs} runs)`);
    L.push("");
  } else L.push(`CI: ${r.github?.error || "skipped"}`, "");
  return L.join("\n");
}

// --render file.json: เขียน .json + .md จากผลที่วัดที่อื่น (notice ของ CI)
const RENDER = arg("render", null);
if (RENDER) {
  const r = JSON.parse(readFileSync(RENDER, "utf8"));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `baseline-${r.date}.json`), JSON.stringify(r, null, 2) + "\n");
  writeFileSync(join(OUT, `baseline-${r.date}.md`), md(r) + "\n");
  process.exit(0);
}
const t0 = Date.now();
const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const r = { v: 1, date, commit: sh("git", ["rev-parse", "--short=8", "HEAD"]).trim(), machine: `${process.platform}-${process.arch} · node ${process.version}${process.env.RUNNER_ENVIRONMENT ? " · " + process.env.RUNNER_ENVIRONMENT : ""}` };
if (BUILD) {
  const b0 = Date.now();
  try { sh("pnpm", ["build:cf"], { env: noProxy, stdio: ["ignore", "ignore", "pipe"] }); r.buildSeconds = Math.round((Date.now() - b0) / 1000); } catch (e) { r.buildError = err(e); }
}
try { r.bundle = bundle(); } catch (e) { r.bundle = null; r.bundleError = err(e); }
r.git = gitFiles();
if (!SKIP.has("lighthouse")) r.lighthouse = await lighthouse();
if (!SKIP.has("knip")) try { r.knip = knip(); } catch (e) { r.knip = { error: err(e) }; }
if (!SKIP.has("jscpd")) r.jscpd = jscpd();
if (!SKIP.has("depcheck")) r.depcheck = depcheck();
if (!SKIP.has("github")) try { r.github = await github(); } catch (e) { r.github = { error: String(e.message).slice(0, 120) }; }
r.seconds = Math.round((Date.now() - t0) / 1000);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `baseline-${date}.json`), JSON.stringify(r, null, 2) + "\n");
writeFileSync(join(OUT, `baseline-${date}.md`), md(r) + "\n");
console.log(JSON.stringify(r));
