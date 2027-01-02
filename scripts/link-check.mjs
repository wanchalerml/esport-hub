/**
 * #link-daily-check (issue #273): เปิดทุกหน้า + ทุก href ของหน้าสาธารณะ + manifest/ไอคอน/sw บนเว็บจริง วันละครั้ง
 * ไม่ล็อกอิน ไม่มี secret ไม่อ่านข้อความผู้ใช้ · ≤ 1 คำขอ/วินาที · เสียแล้วลองซ้ำ 2 ครั้งห่าง 30 วิ ก่อนนับว่าแดง
 * ใช้: node scripts/link-check.mjs [origin …]   (ค่าเริ่ม = arena + chat + app) · LINK_CHECK_GAP_MS / LINK_CHECK_RETRY_MS สำหรับรันในเครื่อง
 * มี GITHUB_TOKEN + GITHUB_REPOSITORY = เปิด/อัปเดต/ปิด issue [link-check]
 */
import { appendFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hrefsIn, isRed, pagesToCheck, PUBLIC_PAGES, syncIssue } from "./link-check-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOSTS = process.argv.length > 2 ? process.argv.slice(2) : ["https://arena.aaiixz.com", "https://chat.aaiixz.com", "https://app.aaiixz.com"];
const GAP = Number(process.env.LINK_CHECK_GAP_MS ?? 1000);
const RETRY = Number(process.env.LINK_CHECK_RETRY_MS ?? 30_000);
const UA = "AaiixZLinkCheck/1.0 (+https://arena.aaiixz.com)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let last = 0;
/** 1 คำขอ (ตามการเด้งในเว็บเราเองทีละขั้น · เด้งออกเว็บอื่น = ถือว่ามีหน้า) */
async function open(url) {
  let at = url;
  for (let hop = 0; hop < 6; hop++) {
    await sleep(Math.max(0, last + GAP - Date.now()));
    last = Date.now();
    let r;
    try {
      r = await fetch(at, { redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
    } catch {
      return { status: 0, html: "" };
    }
    const to = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (!to) {
      const html = (r.headers.get("content-type") ?? "").includes("text/html") ? await r.text().catch(() => "") : (await r.body?.cancel().catch(() => {}), "");
      return { status: r.status, html };
    }
    const next = new URL(to, at);
    if (!HOSTS.includes(next.origin)) return { status: r.status, html: "" };
    at = next.href;
  }
  return { status: 508, html: "" }; // เด้งวนไม่จบ
}

const files = readdirSync(join(ROOT, "src/app"), { recursive: true }).map(String).filter((f) => /(^|\/)(page\.tsx|route\.ts)$/.test(f)).map((f) => `src/app/${f}`);
const assets = ["/manifest.webmanifest", "/sw.js", "/favicon.ico", ...readdirSync(join(ROOT, "public/icons")).map((f) => `/icons/${f}`)];
const todo = new Map();
for (const h of HOSTS) for (const p of [...new Set([...pagesToCheck(files), ...assets])]) todo.set(`${h}/chat${p === "/" ? "" : p}`, p.startsWith("/icons") || assets.includes(p) ? "ไฟล์ของแอป" : "src/app");
const publicUrls = new Set(HOSTS.flatMap((h) => PUBLIC_PAGES.map((p) => `${h}/chat${p === "/" ? "" : p}`)));

let red = [];
// Map วนรายการที่เติมระหว่างทางด้วย → href ที่เจอในหน้าสาธารณะถูกตรวจต่อท้ายเอง (ครั้งเดียวต่อ URL)
for (const [url, from] of todo) {
  const r = await open(url);
  if (isRed(r.status)) red.push({ url, status: r.status, from });
  else if (publicUrls.has(url)) for (const h of hrefsIn(r.html, url, HOSTS)) if (!todo.has(h)) todo.set(h, url);
}
for (let i = 0; i < 2 && red.length; i++) {
  await sleep(RETRY);
  const still = [];
  for (const x of red) {
    const { status } = await open(x.url);
    if (isRed(status)) still.push({ ...x, status });
  }
  red = still;
}

const now = new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
const line = red.length ? `🔴 เสีย ${red.length} จาก ${todo.size} ลิงก์` : `🟢 ผ่านครบ ${todo.size} ลิงก์`;
console.log([`${line} · ${now}`, ...red.map((r) => `  ${r.status || "ต่อไม่ได้"}  ${r.url}  ← ${r.from}`)].join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n${red.map((r) => `- ${r.status || "ต่อไม่ได้"} \`${r.url}\``).join("\n")}\n`);

const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
if (GITHUB_TOKEN && GITHUB_REPOSITORY) {
  const gh = async (path, method = "GET", body) => {
    const r = await fetch(`https://api.github.com${path}`, { method, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": UA }, body: body && JSON.stringify(body) });
    if (!r.ok) throw new Error(`GitHub ${method} ${path.split("?")[0]} → ${r.status}`);
    return r.json();
  };
  console.log(`issue: ${await syncIssue(gh, GITHUB_REPOSITORY, red, now)}`);
}
process.exitCode = red.length ? 1 : 0;
