// เรียงคำสั่ง INSERT ของ data dump ตามลำดับ foreign key (ตารางแม่ก่อนลูก) — workflow "Move D1 to APAC" (#esport-d1-apac)
// เหตุผล: D1 นำเข้าไฟล์ใหญ่เป็นหลายช่วง → PRAGMA defer_foreign_keys ไม่ครอบทั้งไฟล์ ลูกมาก่อนแม่ = FOREIGN KEY constraint failed
//   node scripts/d1-sort-data.mjs <tables.sql> <data.sql> <out.sql>
// data dump ของ D1 = 1 คำสั่งต่อบรรทัด (ขึ้นบรรทัดในข้อความถูกแปลงเป็น replace(...,'\n',char(10)) แล้ว) → แยกตามบรรทัดได้ปลอดภัย
import { readFileSync, writeFileSync } from "node:fs";

const [schemaFile, dataFile, out] = process.argv.slice(2);
const schema = readFileSync(schemaFile, "utf8");
const deps = new Map();
// schema ไม่มีสตริงที่มี ; → แยกคำสั่งด้วย ; ท้ายบรรทัดได้
for (const stmt of schema.split(/;\s*\n/)) {
  const m = stmt.match(/^\s*CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?(\w+)["`]?/i);
  if (m) deps.set(m[1], new Set([...stmt.matchAll(/REFERENCES\s+["`]?(\w+)["`]?/gi)].map((r) => r[1]).filter((t) => t !== m[1])));
  const alt = stmt.match(/^\s*ALTER TABLE\s+["`]?(\w+)["`]?[\s\S]*REFERENCES\s+["`]?(\w+)["`]?/i);
  if (alt) deps.get(alt[1])?.add(alt[2]);
}
const order = [];
const state = new Map();
const visit = (t, path = []) => {
  if (state.get(t) === 2) return;
  if (state.get(t) === 1) return console.warn(`วงจร FK: ${[...path, t].join(" → ")} (ปล่อยตามลำดับเดิม)`);
  state.set(t, 1);
  for (const d of deps.get(t) ?? []) if (deps.has(d)) visit(d, [...path, t]);
  state.set(t, 2);
  order.push(t);
};
for (const t of deps.keys()) visit(t);
const rank = new Map(order.map((t, i) => [t, i]));

const head = [];
const rows = [];
for (const line of readFileSync(dataFile, "utf8").split("\n")) {
  const m = line.match(/^INSERT INTO\s+["`]?(\w+)["`]?/i);
  if (m) rows.push({ t: m[1], line, i: rows.length });
  else if (line.trim()) head.push(line);
}
rows.sort((a, b) => (rank.get(a.t) ?? 1e9) - (rank.get(b.t) ?? 1e9) || a.i - b.i);
writeFileSync(out, [...head, ...rows.map((r) => r.line)].join("\n") + "\n");
console.log(`เรียง ${rows.length} แถว ตาม FK ของ ${order.length} ตาราง`);
