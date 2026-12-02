// ตรวจแถวที่ foreign key ชี้ไปไม่เจอ (PRAGMA foreign_key_check) — อ่านอย่างเดียว · ใช้ก่อนย้าย D1 (#esport-d1-apac)
//   node scripts/d1-fkcheck.mjs <uuid>   → พิมพ์ตาราง/จำนวน (ไม่พิมพ์ข้อมูลผู้ใช้) · exit 1 ถ้าพบ
import { appendFileSync } from "node:fs";

const [DB] = process.argv.slice(2);
const { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACC } = process.env;
const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/d1/database/${DB}/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ sql: "PRAGMA foreign_key_check" }),
});
const j = await r.json();
if (!j.success) throw new Error(`foreign_key_check: ${JSON.stringify(j.errors).slice(0, 300)}`);
const rows = j.result[0].results;
const by = {};
for (const x of rows) by[`${x.table} → ${x.parent}`] = (by[`${x.table} → ${x.parent}`] ?? 0) + 1;
const out = rows.length ? `- ⚠️ foreign key ชี้ไปไม่เจอ ${rows.length} แถว: ${Object.entries(by).map(([k, n]) => `${k} (${n})`).join(" · ")}` : "- foreign key ครบทุกแถว ✅";
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out + "\n");
process.exit(rows.length ? 1 : 0);
