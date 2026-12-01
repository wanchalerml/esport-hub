// ใช้ใน GitHub Actions เท่านั้น: หา/สร้าง D1 แล้วเขียน database_id ลง wrangler.jsonc
// และเพิ่ม R2 binding ถ้ามี bucket อยู่แล้ว (ไม่สร้าง R2 เอง — เปิด R2 = Kelvin ตัดสิน)
//   node scripts/ci-wrangler-config.mjs                  → preview (esport-hub / esport-hub-media)
//   node scripts/ci-wrangler-config.mjs --env production → production (aaiixz-arena / aaiixz-arena-media)
// ไม่มี secret ในไฟล์นี้: wrangler อ่าน CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID จาก env ของ Actions
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const prod = process.argv.includes("production");
const DB_NAME = prod ? "aaiixz-arena" : "esport-hub";
const BUCKET = prod ? "aaiixz-arena-media" : "esport-hub-media";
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

// แก้เฉพาะส่วนของ env ที่ deploy (ส่วนบน = preview, หลัง "env": { = production)
const cfg = readFileSync("wrangler.jsonc", "utf8");
const cut = cfg.indexOf('"env": {');
let [head, tail] = cut < 0 ? [cfg, ""] : [cfg.slice(0, cut), cfg.slice(cut)];
const patch = (part) => {
  part = part.replace(/("database_name":\s*"[^"]+",\s*"database_id":\s*)"[^"]*"/, `$1"${db.uuid}"`);
  if (hasBucket) part = part.replace(/"r2_buckets":\s*\[\]/, `"r2_buckets": [{ "binding": "MEDIA", "bucket_name": "${BUCKET}" }]`);
  return part;
};
if (prod) tail = patch(tail);
else head = patch(head);
writeFileSync("wrangler.jsonc", head + tail);
console.log(`${prod ? "production" : "preview"}: D1 ${DB_NAME} = ${db.uuid} · R2 ${hasBucket ? "on" : "off"}`);
summary(`- ${prod ? "production" : "preview"} · D1: \`${DB_NAME}\` · R2: ${hasBucket ? "เปิด" : "ยังไม่เปิด (รูป/สติกเกอร์ปิดอยู่)"}`);
