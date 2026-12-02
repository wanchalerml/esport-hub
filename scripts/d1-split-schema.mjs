// แยก schema dump ของ D1 เป็น (1) ตาราง/ดัชนี (2) trigger — ใช้ใน workflow "Move D1 to APAC" (#esport-d1-apac)
// เหตุผล: นำเข้าข้อมูลก่อนสร้าง trigger (กัน trigger นับซ้ำ เช่น member_count) และสร้างทุกตารางก่อนใส่ข้อมูล (กัน FK หาตารางแม่ไม่เจอ)
//   node scripts/d1-split-schema.mjs <schema.sql> <out-tables.sql> <out-triggers.sql>
// schema dump ไม่มีข้อมูลผู้ใช้ จึงแยกตามบรรทัดได้ปลอดภัย (ไม่มีสตริงหลายบรรทัด)
import { readFileSync, writeFileSync } from "node:fs";

const [src, outTables, outTriggers] = process.argv.slice(2);
const lines = readFileSync(src, "utf8").split("\n");
const tables = [];
const triggers = [];
let inTrigger = false;
for (const line of lines) {
  if (/^\s*CREATE\s+TRIGGER\b/i.test(line)) inTrigger = true;
  (inTrigger ? triggers : tables).push(line);
  if (inTrigger && /\bEND\s*;\s*$/i.test(line)) inTrigger = false;
}
writeFileSync(outTables, tables.join("\n"));
writeFileSync(outTriggers, triggers.join("\n"));
console.log(`tables/indexes: ${tables.filter((l) => /^\s*CREATE\s/i.test(l)).length} · triggers: ${triggers.filter((l) => /^\s*CREATE\s+TRIGGER/i.test(l)).length}`);
