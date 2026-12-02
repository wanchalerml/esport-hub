// ตรวจว่า D1 สองตัวเหมือนกันทุกแถว (#esport-d1-apac) — ใช้ใน workflow "Move D1 to APAC" เท่านั้น
//   node scripts/d1-compare.mjs <old-uuid> <new-uuid>
// เทียบ: รายชื่อตาราง/ดัชนี/trigger (sql) · จำนวนแถว · sha256 ของทุกแถวเรียงตามทุกคอลัมน์ · ไม่พิมพ์ข้อมูลผู้ใช้ (พิมพ์แค่ชื่อตาราง/ตัวเลข/hash สั้น)
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";

const [OLD, NEW] = process.argv.slice(2);
const { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACC } = process.env;
if (!OLD || !NEW || !TOKEN || !ACC) throw new Error("usage: d1-compare <old> <new> (ต้องมี CLOUDFLARE_API_TOKEN/ACCOUNT_ID)");
const IGNORE = (n) => n.startsWith("sqlite_") || n.startsWith("_cf_") || n === "_d1_cutover";
const summary = (s) => (console.log(s), process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + "\n"));

async function q(db, sql) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/d1/database/${db}/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ sql }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.success) return j.result[0].results;
    if (attempt >= 4) throw new Error(`D1 query failed (${r.status}): ${JSON.stringify(j.errors ?? j).slice(0, 300)}`);
    await new Promise((s) => setTimeout(s, 1000 * attempt));
  }
}
const h = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

const schema = async (db) =>
  (await q(db, "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")).filter((r) => !IGNORE(r.name) && !IGNORE(r.tbl_name));
const [so, sn] = await Promise.all([schema(OLD), schema(NEW)]);
let ok = h(so) === h(sn);
summary(`schema (ตาราง/ดัชนี/trigger ${so.length} รายการ): ${ok ? "ตรง" : "ไม่ตรง ❌"}`);
if (!ok) {
  const a = new Set(so.map((r) => `${r.type}:${r.name}`)), b = new Set(sn.map((r) => `${r.type}:${r.name}`));
  summary(`  เฉพาะเก่า: ${[...a].filter((x) => !b.has(x)).join(", ") || "-"} · เฉพาะใหม่: ${[...b].filter((x) => !a.has(x)).join(", ") || "-"}`);
}

const tables = so.filter((r) => r.type === "table").map((r) => r.name);
let totalOld = 0, totalNew = 0;
summary("| ตาราง | แถว (เก่า) | แถว (ใหม่) | sha256 |\n|---|---|---|---|");
for (const t of tables) {
  const cols = (await q(OLD, `SELECT count(*) AS n FROM pragma_table_info('${t.replace(/'/g, "''")}')`))[0].n;
  const order = Array.from({ length: cols }, (_, i) => i + 1).join(",");
  const sql = `SELECT * FROM "${t.replace(/"/g, '""')}" ORDER BY ${order}`;
  const [ro, rn] = await Promise.all([q(OLD, sql), q(NEW, sql)]);
  const [ho, hn] = [h(ro), h(rn)];
  const same = ro.length === rn.length && ho === hn;
  totalOld += ro.length;
  totalNew += rn.length;
  if (!same) ok = false;
  summary(`| ${t} | ${ro.length} | ${rn.length} | ${same ? ho.slice(0, 12) : `❌ ${ho.slice(0, 8)} ≠ ${hn.slice(0, 8)}`} |`);
}
summary(`รวม ${tables.length} ตาราง · แถว เก่า ${totalOld} / ใหม่ ${totalNew} → ${ok ? "✅ ตรงทั้งหมด" : "❌ ไม่ตรง"}`);
process.exit(ok ? 0 : 1);
