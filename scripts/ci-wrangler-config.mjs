// ใช้ใน GitHub Actions เท่านั้น: หา/สร้าง D1 "esport-hub" แล้วเขียน database_id ลง wrangler.jsonc
// และเพิ่ม R2 binding ถ้ามี bucket "esport-hub-media" อยู่แล้ว (ไม่สร้าง R2 เอง — เปิด R2 = Kelvin ตัดสิน)
// ไม่มี secret ในไฟล์นี้: wrangler อ่าน CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID จาก env ของ Actions
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const DB_NAME = "esport-hub";
const BUCKET = "esport-hub-media";
const wr = (...args) => execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");

const findDb = () => JSON.parse(wr("d1", "list", "--json")).find((d) => d.name === DB_NAME);
let db = findDb();
if (!db) {
  console.log(`creating D1 ${DB_NAME}`);
  wr("d1", "create", DB_NAME);
  db = findDb();
}
if (!db?.uuid) throw new Error("D1 database not found after create");

let hasBucket = false;
try {
  hasBucket = new RegExp(`name:\\s+${BUCKET}\\b`).test(wr("r2", "bucket", "list"));
} catch {
  console.log("R2 not enabled on this account (ok — media features stay off)");
}

let cfg = readFileSync("wrangler.jsonc", "utf8");
cfg = cfg.replace(/"database_id":\s*"[^"]*"/, `"database_id": "${db.uuid}"`);
if (hasBucket) {
  cfg = cfg.replace(/"r2_buckets":\s*\[\]/, `"r2_buckets": [{ "binding": "MEDIA", "bucket_name": "${BUCKET}" }]`);
}
writeFileSync("wrangler.jsonc", cfg);
console.log(`D1 ${DB_NAME} = ${db.uuid} · R2 ${hasBucket ? "on" : "off"}`);
summary(`- D1: \`${DB_NAME}\` · R2: ${hasBucket ? "เปิด" : "ยังไม่เปิด (รูป/สติกเกอร์ปิดอยู่)"}`);
