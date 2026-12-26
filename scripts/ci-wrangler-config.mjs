// ใช้ใน GitHub Actions เท่านั้น: หา/สร้าง D1 แล้วเขียน database_id ลง wrangler.jsonc
// และเพิ่ม R2 binding ถ้ามี bucket อยู่แล้ว (ไม่สร้าง R2 เอง — เปิด R2 = Kelvin ตัดสิน)
//   node scripts/ci-wrangler-config.mjs                  → preview (esport-hub / esport-hub-media)
//   node scripts/ci-wrangler-config.mjs --env production → production (aaiixz-arena / aaiixz-arena-media)
// ไม่มี secret ในไฟล์นี้: wrangler อ่าน CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID จาก env ของ Actions
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { D1_PREVIEW, D1_PROD, apacName, pickD1Name } from "./d1-names.mjs"; // #d1-read-apac: ชื่อ D1 ที่เดียวร่วมกับ d1-read

const prod = process.argv.includes("production");
const DB_NAME = prod ? D1_PROD : D1_PREVIEW;
const BUCKET = prod ? "aaiixz-arena-media" : "esport-hub-media";
// #91-r2 (Kelvin 15:42): bucket แยกเฉพาะรูปแจ้งปัญหา · private (ไม่เปิด public/r2.dev) · lifecycle ลบ 30 วัน
// CI สร้างเองถ้ายังไม่มี (R2 เปิดอยู่แล้วบนบัญชี · ฟรี) · ห้ามใช้ bucket อื่นปน (เช่น aaiixz-arena-voice)
// สร้าง/ตั้ง lifecycle ไม่ได้ (token ไม่มีสิทธิ์ R2 Edit) = ไม่ล้ม deploy · รูปเก็บ D1 ≤ 50 MB + แจ้งในสรุป
const REPORTS_BUCKET = prod ? "aaiixz-arena-reports" : "aaiixz-arena-reports-preview";
const REPORTS_RULE = "reports-expire-30d";
const wr = (...args) => execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");

const list = () => JSON.parse(wr("d1", "list", "--json"));
const findDb = (name) => list().find((d) => d.name === name);

/**
 * ย้าย D1 ไป APAC (#esport-d1-apac): ถ้ามี `<ชื่อ>-apac` ที่ workflow "Move D1 to APAC" ตรวจครบแล้ว (ตาราง _d1_cutover state=done)
 * → ใช้ตัวใหม่ · ย้อนกลับ = state อื่น → กลับไปใช้ตัวเดิม (ไม่ลบตัวไหนเลย)
 */
function cutoverDone(name) {
  try {
    const out = JSON.parse(wr("d1", "execute", name, "--remote", "--json", "--command", "SELECT state FROM _d1_cutover ORDER BY at DESC LIMIT 1"));
    return out?.[0]?.results?.[0]?.state === "done";
  } catch {
    return false; // ยังไม่มีตาราง = ยังไม่ย้าย
  }
}
const APAC = apacName(DB_NAME);
const apac = findDb(APAC);
const useName = pickD1Name(DB_NAME, !!apac && cutoverDone(APAC));
let db = findDb(useName);
if (!db) {
  // สร้างใหม่ = APAC เสมอ (ผู้ใช้หลักอยู่ไทย/ลาว)
  console.log(`creating D1 ${useName} (location apac)`);
  wr("d1", "create", useName, "--location", "apac");
  db = findDb(useName);
}
if (!db?.uuid) throw new Error("D1 database not found after create");

let hasBucket = false;
let hasReports = false;
try {
  const buckets = wr("r2", "bucket", "list");
  hasBucket = new RegExp(`name:\\s+${BUCKET}\\b`).test(buckets);
  hasReports = new RegExp(`name:\\s+${REPORTS_BUCKET}\\b`).test(buckets);
} catch {
  console.log("R2 not enabled on this account (ok — media features stay off)");
}
let reportsNote = "";
try {
  if (!hasReports) {
    console.log(`creating R2 bucket ${REPORTS_BUCKET} (private · apac)`);
    wr("r2", "bucket", "create", REPORTS_BUCKET, "--location", "apac");
    hasReports = new RegExp(`name:\\s+${REPORTS_BUCKET}\\b`).test(wr("r2", "bucket", "list"));
    reportsNote += hasReports ? " · สร้าง bucket ใหม่" : "";
  }
  if (hasReports) {
    if (!wr("r2", "bucket", "lifecycle", "list", REPORTS_BUCKET).includes(REPORTS_RULE)) {
      wr("r2", "bucket", "lifecycle", "add", REPORTS_BUCKET, REPORTS_RULE, "--expire-days", "30", "--force");
      reportsNote += " · ตั้ง lifecycle 30 วัน";
    }
    reportsNote += wr("r2", "bucket", "lifecycle", "list", REPORTS_BUCKET).includes(REPORTS_RULE) ? " · lifecycle 30 วัน ✅" : " · ⚠️ lifecycle ไม่พบ (cron ลบ 30 วันแทน)";
  }
} catch (e) {
  console.log(`R2 reports bucket: ${String(e?.stderr ?? e).split("\n")[0]}`);
  reportsNote += " · ⚠️ สร้าง/ตั้ง bucket ไม่ได้ (token ต้องมีสิทธิ์ Workers R2 Storage Edit)";
}

// แก้เฉพาะส่วนของ env ที่ deploy (ส่วนบน = preview, หลัง "env": { = production)
const cfg = readFileSync("wrangler.jsonc", "utf8");
const cut = cfg.indexOf('"env": {');
let [head, tail] = cut < 0 ? [cfg, ""] : [cfg.slice(0, cut), cfg.slice(cut)];
const patch = (part) => {
  part = part.replace(/"database_name":\s*"[^"]+",\s*"database_id":\s*"[^"]*"/, `"database_name": "${useName}", "database_id": "${db.uuid}"`);
  const r2 = [
    ...(hasBucket ? [`{ "binding": "MEDIA", "bucket_name": "${BUCKET}" }`] : []),
    ...(hasReports ? [`{ "binding": "REPORTS", "bucket_name": "${REPORTS_BUCKET}" }`] : []),
  ];
  if (r2.length) part = part.replace(/"r2_buckets":\s*\[\]/, `"r2_buckets": [${r2.join(", ")}]`);
  return part;
};
if (prod) tail = patch(tail);
else head = patch(head);
writeFileSync("wrangler.jsonc", head + tail);
console.log(`${prod ? "production" : "preview"}: D1 ${useName} = ${db.uuid} · R2 ${hasBucket ? "on" : "off"} · reports ${hasReports ? "on" : "off"}`);
summary(`- ${prod ? "production" : "preview"} · D1: \`${useName}\` · R2: ${hasBucket ? "เปิด" : "ยังไม่เปิด (รูป/สติกเกอร์ปิดอยู่)"} · รูปแจ้งปัญหา: ${hasReports ? `R2 \`${REPORTS_BUCKET}\`` : "D1 (≤ 50 MB)"}${reportsNote}`);
