import { describe, expect, it } from "vitest";
import { checkSql, formatRows, isAggColumn, isMeta } from "../scripts/d1-read.mjs";
import wf from "../.github/workflows/d1-read.yml?raw";
import doc from "../docs/d1-read-token.md?raw";

/** #d1-read-token: ตัวกรอง SQL อ่านอย่างเดียว + ซ่อนข้อมูลผู้ใช้ใน log (repo public) */
describe("#d1-read-token checkSql", () => {
  it.each([
    "SELECT count(*) AS n FROM profiles",
    "select status, count(*) as n from support_threads group by status;",
    "WITH x AS (SELECT 1 AS n) SELECT n FROM x",
    "SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1",
    "PRAGMA table_info(profiles)",
    "PRAGMA table_list",
  ])("รับ: %s", (sql) => {
    expect(checkSql(sql).ok).toBe(true);
  });

  it.each([
    ["", "ว่าง"],
    ["SELECT 1; SELECT 2", "หลายคำสั่ง"],
    ["SELECT 1; DROP TABLE profiles", "หลายคำสั่ง"],
    ["INSERT INTO profiles (id) VALUES ('x')", "INSERT"],
    ["UPDATE profiles SET x = 1", "UPDATE"],
    ["DELETE FROM profiles", "DELETE"],
    ["DROP TABLE profiles", "DROP"],
    ["ALTER TABLE profiles ADD c TEXT", "ALTER"],
    ["ATTACH DATABASE 'x' AS y", "ATTACH"],
    ["WITH x AS (SELECT 1) DELETE FROM profiles", "DELETE"],
    ["CREATE TABLE t (a)", "CREATE"],
    ["SELECT 1 -- x", "คอมเมนต์"],
    ["SELECT 1 -- ; DROP", "หลายคำสั่ง"],
    ["SELECT /* x */ 1", "คอมเมนต์"],
    ["PRAGMA foreign_keys = OFF", "PRAGMA"],
    ["PRAGMA writable_schema", "PRAGMA"],
    ["EXPLAIN SELECT 1", "รับเฉพาะ"],
    ["VACUUM", "VACUUM"],
  ])("ปฏิเสธ: %s", (sql, why) => {
    const r = checkSql(sql);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.reason).toContain(why);
  });

  it("ยาวเกินเพดาน = ปฏิเสธ · ; ท้ายคำสั่งเดียวตัดออก", () => {
    expect(checkSql(`SELECT '${"a".repeat(2100)}'`).ok).toBe(false);
    expect(checkSql("SELECT 1;")).toEqual({ ok: true, sql: "SELECT 1", meta: false });
  });
});

describe("#d1-read-token meta/ซ่อนค่า", () => {
  it("meta = เฉพาะตารางโครงสร้าง · ไม่แน่ใจ = ไม่ใช่ meta", () => {
    expect(isMeta("SELECT name FROM sqlite_master WHERE type = 'table'")).toBe(true);
    expect(isMeta("SELECT * FROM d1_migrations")).toBe(true);
    expect(isMeta("SELECT * FROM pragma_table_info('profiles')")).toBe(true);
    expect(isMeta("SELECT * FROM profiles")).toBe(false);
    expect(isMeta("SELECT * FROM sqlite_master, profiles")).toBe(false);
    expect(isMeta("SELECT * FROM sqlite_master JOIN profiles")).toBe(false);
    expect(isMeta("SELECT * FROM (SELECT * FROM profiles)")).toBe(false);
    expect(isMeta("SELECT 1")).toBe(false);
  });

  it("คอลัมน์สรุป", () => {
    for (const c of ["n", "count", "count(*)", "COUNT(id)", "sum(x)", "max(created_at)", "rows", "msg_count", "total_n", "avg_ms"]) expect(isAggColumn(c)).toBe(true);
    for (const c of ["email", "content", "birth_date", "phone", "name", "id"]) expect(isAggColumn(c)).toBe(false);
  });

  it("ตารางผู้ใช้: พิมพ์แค่ตัวเลขสรุป · email/ข้อความ/วันเกิดไม่หลุด", () => {
    const rows = [{ email: "a@b.co", content: "ความลับ", birth_date: 1_100_000_000_000, n: 3, "count(*)": "7" }];
    const out = formatRows(rows, false).join("\n");
    expect(out).not.toContain("a@b.co");
    expect(out).not.toContain("ความลับ");
    expect(out).not.toContain("1100000000000");
    expect(out).toContain("| • | • | • | 3 | • |"); // count(*) เป็นข้อความ (ไม่ใช่ตัวเลข) = ซ่อน
    expect(out).toContain("ซ่อนค่าคอลัมน์ที่ไม่ใช่สรุป");
  });

  it("meta พิมพ์ได้หมด · จำกัดแถว", () => {
    expect(formatRows([{ name: "0051_support_thai_midnight.sql" }], true).join("\n")).toContain("0051_support_thai_midnight.sql");
    const many = Array.from({ length: 150 }, (_, i) => ({ n: i }));
    const out = formatRows(many, false);
    expect(out[0]).toContain("แสดง 100 แถวแรก");
    expect(out.filter((l) => l.startsWith("| ") && /\d/.test(l)).length).toBe(100);
  });
});

describe("#d1-read-token workflow + docs", () => {
  it("dispatch อย่างเดียว · token อ่านอย่างเดียวแยกจาก deploy · SQL ผ่าน env · GitHub runner", () => {
    expect(wf).toMatch(/on:\n {2}workflow_dispatch:/);
    expect(wf).not.toMatch(/\n {2}(push|pull_request|schedule):/);
    expect(wf).toContain("secrets.CF_D1_READ_TOKEN");
    expect(wf).not.toContain("CLOUDFLARE_API_TOKEN:");
    expect(wf).toContain("SQL: ${{ inputs.sql }}");
    expect(wf).not.toMatch(/run:.*inputs\.sql/);
    expect(wf).toContain("permissions:\n  contents: read");
    expect(wf).toContain("runs-on: ubuntu-24.04");
  });

  it("docs: ขั้นตอนสร้าง token D1 Read + ชื่อ secret", () => {
    expect(doc).toContain("D1");
    expect(doc).toContain("Read");
    expect(doc).toContain("CF_D1_READ_TOKEN");
  });
});
