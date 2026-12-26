#!/usr/bin/env node
/**
 * #d1-read-token (Kelvin ac5 15 ธ.ค.): อ่าน D1 prod อย่างเดียวจาก workflow_dispatch "D1 read" — ให้ DEV/แผน query ตาราง prod ตรง ไม่พึ่ง log
 *   SQL='SELECT count(*) AS n FROM profiles' node scripts/d1-read.mjs
 * env: CF_D1_READ_TOKEN (token สิทธิ์ Account › D1 › Read เท่านั้น · Kelvin สร้างเอง) · CLOUDFLARE_ACCOUNT_ID · SQL · D1_ENV (production|preview · ชื่อ DB มาจาก scripts/d1-names.mjs ที่เดียวกับ deploy: ย้าย APAC แล้ว = <ชื่อ>-apac)
 * API ที่ใช้ (ตาม OpenAPI ของ Cloudflare รับ "D1 Read" ได้ทั้งคู่): GET /accounts/{id}/d1/database?name= · POST /accounts/{id}/d1/database/{uuid}/query
 *
 * กันสองชั้น: (1) token อ่านอย่างเดียว (2) ตัวกรองนี้รับเฉพาะ SELECT/WITH/PRAGMA ที่อ่านอย่างเดียว 1 คำสั่ง
 * repo นี้ public → log ของ Actions ใครก็เห็น: ผลจากตารางผู้ใช้พิมพ์เฉพาะคอลัมน์สรุป (count/sum/avg/min/max/total) ที่เป็นตัวเลข · ค่าอื่นซ่อน
 * ตาราง meta (sqlite_master / d1_migrations / PRAGMA) พิมพ์ได้ทั้งหมด (โครงสร้าง ไม่ใช่ข้อมูลผู้ใช้)
 */
import { appendFileSync, readdirSync } from "node:fs";
import { apacName, baseName, pickD1Name } from "./d1-names.mjs";

export const MAX_SQL = 2000;
export const MAX_ROWS = 100;
const FORBIDDEN = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|ATTACH|DETACH|CREATE|REPLACE|UPSERT|VACUUM|REINDEX|ANALYZE|TRUNCATE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|LOAD_EXTENSION)\b/i;
/** PRAGMA ที่อ่านอย่างเดียว (รูป `PRAGMA x` หรือ `PRAGMA x(ตาราง)` · ห้าม `=`) */
export const READ_PRAGMAS = new Set(["table_info", "table_xinfo", "table_list", "index_list", "index_info", "index_xinfo", "foreign_key_list", "foreign_key_check", "quick_check"]);
/** ตารางโครงสร้าง — ผลพิมพ์ได้ทั้งหมด */
export const META_TABLES = new Set(["sqlite_master", "sqlite_schema", "d1_migrations", ...[...READ_PRAGMAS].map((p) => `pragma_${p}`)]);

/** ตรวจ SQL: { ok, sql, meta } หรือ { ok:false, reason } */
export function checkSql(input) {
  let sql = String(input ?? "").trim();
  if (!sql) return { ok: false, reason: "ว่าง" };
  if (sql.length > MAX_SQL) return { ok: false, reason: `ยาวเกิน ${MAX_SQL} ตัว` };
  sql = sql.replace(/;\s*$/, "");
  if (sql.includes(";")) return { ok: false, reason: "หลายคำสั่ง (;) ไม่รับ" };
  if (/--|\/\*/.test(sql)) return { ok: false, reason: "คอมเมนต์ใน SQL ไม่รับ" };
  const bad = FORBIDDEN.exec(sql);
  if (bad) return { ok: false, reason: `คำสั่งเขียน/แก้ (${bad[1].toUpperCase()}) ไม่รับ — อ่านอย่างเดียว` };
  const pragma = /^PRAGMA\s+([a-z_]+)\s*(?:\(\s*["'`]?[A-Za-z_][\w]*["'`]?\s*\))?$/i.exec(sql);
  if (/^PRAGMA\b/i.test(sql)) {
    if (!pragma || !READ_PRAGMAS.has(pragma[1].toLowerCase())) return { ok: false, reason: `PRAGMA รับเฉพาะ ${[...READ_PRAGMAS].join(", ")} (ห้าม =)` };
    return { ok: true, sql, meta: true };
  }
  if (!/^(SELECT|WITH)\b/i.test(sql)) return { ok: false, reason: "รับเฉพาะ SELECT / WITH … SELECT / PRAGMA" };
  return { ok: true, sql, meta: isMeta(sql) };
}

/** ทุกตารางที่ FROM/JOIN อ้างเป็นตาราง meta และไม่มี comma-join (กันพลาดฝั่งปลอดภัย: ไม่แน่ใจ = ไม่ใช่ meta = ซ่อนค่า) */
export function isMeta(sql) {
  if (/\b(?:from|join)\s+[\w"`]+(?:\s+(?:as\s+)?\w+)?\s*,/i.test(sql)) return false;
  const refs = [...sql.matchAll(/\b(?:from|join)\s+(["`]?)([A-Za-z_]\w*)\1/gi)].map((m) => m[2].toLowerCase());
  const subq = (sql.match(/\b(?:from|join)\s*\(/gi) ?? []).length;
  return refs.length > 0 && refs.every((t) => META_TABLES.has(t)) && subq === 0;
}

const AGG = /^(?:count|sum|avg|total|min|max)\s*\(|^(?:n|c|cnt|count|total|rows?)$|_(?:count|n|total|sum|avg|min|max)$|^(?:count|sum|avg|total|min|max)_/i;
/** คอลัมน์สรุปที่พิมพ์ได้ (ชื่อบอกว่าเป็นการนับ/สรุป) */
export const isAggColumn = (name) => AGG.test(String(name).trim());

/** แปลงผลเป็น markdown · meta = พิมพ์หมด · ไม่ใช่ meta = เฉพาะคอลัมน์สรุปที่เป็นตัวเลข/ว่าง */
export function formatRows(rows, meta) {
  const list = Array.isArray(rows) ? rows : [];
  const cols = list.length ? Object.keys(list[0]) : [];
  const out = [`- แถว: ${list.length}${list.length > MAX_ROWS ? ` (แสดง ${MAX_ROWS} แถวแรก)` : ""}`];
  if (!cols.length) return out;
  const hidden = meta ? [] : cols.filter((c) => !isAggColumn(c));
  if (hidden.length) out.push(`- ซ่อนค่าคอลัมน์ที่ไม่ใช่สรุป (repo public): ${hidden.join(", ")} — ใช้ count(*) / GROUP BY + count แทน`);
  const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 120);
  const cell = (c, v) => {
    if (v === null || v === undefined) return "∅";
    if (meta) return esc(v);
    if (!isAggColumn(c)) return "•";
    return typeof v === "number" ? String(v) : "•";
  };
  out.push("", `| ${cols.map(esc).join(" | ")} |`, `| ${cols.map(() => "---").join(" | ")} |`);
  for (const r of list.slice(0, MAX_ROWS)) out.push(`| ${cols.map((c) => cell(c, r[c])).join(" | ")} |`);
  return out;
}

async function cf(path, init) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${process.env.CF_D1_READ_TOKEN}`, "content-type": "application/json" },
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) {
    const msg = (j?.errors ?? []).map((e) => `${e.code} ${e.message}`).join(" · ") || `HTTP ${r.status}`;
    throw new Error(msg);
  }
  return j.result;
}

/**
 * เลือกชื่อ DB เหมือน deploy (ci-wrangler-config): มี `<ชื่อ>-apac` และตาราง _d1_cutover แถวล่าสุด state = done → ใช้ -apac · ไม่งั้นตัวเดิม
 * คืน { name, note } · note = บรรทัดอธิบายเหตุผลลง Summary (ไม่พิมพ์ uuid) · cfFn ฉีดได้ในเทสต์
 */
export async function resolveD1(env, cfFn = cf) {
  const base = baseName(env);
  const apac = apacName(base);
  const hit = async (n) => ((await cfFn(`/d1/database?name=${encodeURIComponent(n)}`)) ?? []).find((d) => d.name === n);
  const apacDb = await hit(apac);
  if (!apacDb) return { name: base, db: await hit(base), note: `ไม่มี ${apac} → ใช้ ${base}` };
  let state = "?";
  try {
    const res = await cfFn(`/d1/database/${apacDb.uuid}/query`, { method: "POST", body: JSON.stringify({ sql: "SELECT state FROM _d1_cutover ORDER BY at DESC LIMIT 1" }) });
    state = (Array.isArray(res) ? res[0] : res)?.results?.[0]?.state ?? "ไม่มีแถว";
  } catch (e) {
    state = `อ่านไม่ได้ (${String(e.message).slice(0, 60)})`;
  }
  const name = pickD1Name(base, state === "done");
  return { name, db: name === apac ? apacDb : await hit(base), note: `มี ${apac} · cutover = ${state} → ใช้ ${name}` };
}

/** ไฟล์ล่าสุดใน migrations/ (ชื่อเต็ม เช่น 0052_fcm_perms.sql) · อ่านจาก checkout ของ workflow */
export const latestOf = (files) => [...files].filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort().at(-1) ?? null;
export function latestMigrationFile(dir = new URL("../migrations/", import.meta.url)) {
  return latestOf(readdirSync(dir));
}

/**
 * #d1-read-fix (Kelvin ac5 17 ธ.ค.): บรรทัดแรกของทุกรอบ = ชื่อ DB · database_id 8 ตัวแรก · d1_migrations ล่าสุด
 * ไม่ตรงไฟล์ล่าสุดใน migrations/ = ⚠ บนสุด (อ่านผิด DB หรือ deploy ยังไม่ถึง) · พิมพ์ได้: ชื่อไฟล์ migration = โครงสร้าง ไม่ใช่ข้อมูลผู้ใช้
 */
export function headerLines({ name, uuid, last, latest, env }) {
  const ok = !!last && !!latest && last === latest;
  const id = uuid ? String(uuid).slice(0, 8) : "?";
  const head = `### D1 read · \`${name}\` (${env}) · id ${id} · d1_migrations ล่าสุด ${last ?? "อ่านไม่ได้"}`;
  if (ok) return [head];
  return [`⚠ **ไม่ตรงไฟล์ล่าสุดใน migrations/** (${latest ?? "?"}) — อาจอ่านผิด DB หรือ deploy ยังไม่ถึง · อย่าเชื่อผลจนกว่าจะตรวจ`, head];
}

async function main() {
  const summary = (s) => {
    console.log(s);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + "\n");
  };
  if (!process.env.CF_D1_READ_TOKEN) {
    summary("### D1 read\n- ❌ ยังไม่มี secret `CF_D1_READ_TOKEN` (Kelvin สร้างตาม docs/d1-read-token.md)");
    process.exit(1);
  }
  const chk = checkSql(process.env.SQL);
  if (!chk.ok) {
    summary(`### D1 read\n- ❌ ไม่รัน: ${chk.reason}`);
    process.exit(1);
  }
  const env = process.env.D1_ENV === "preview" ? "preview" : "production";
  const { name, db, note } = await resolveD1(env);
  if (!db) {
    summary(`### D1 read · \`${name}\` (${env})\n- DB: ${note}\n- ❌ ไม่พบ D1 ชื่อ ${name}`);
    process.exit(1);
  }
  let last = null;
  try {
    const m = await cf(`/d1/database/${db.uuid}/query`, { method: "POST", body: JSON.stringify({ sql: "SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1" }) });
    last = (Array.isArray(m) ? m[0] : m)?.results?.[0]?.name ?? null;
  } catch {
    last = null;
  }
  for (const l of headerLines({ name, uuid: db.uuid, last, latest: latestMigrationFile(), env })) summary(l);
  summary(`- DB: ${note}`);
  const res = await cf(`/d1/database/${db.uuid}/query`, { method: "POST", body: JSON.stringify({ sql: chk.sql }) });
  const first = Array.isArray(res) ? res[0] : res;
  summary(`- SQL: \`${chk.sql.replace(/`/g, "'")}\`${chk.meta ? " (โครงสร้าง)" : ""}`);
  summary(`- rows_read: ${first?.meta?.rows_read ?? "?"} · ms: ${first?.meta?.duration ?? "?"}`);
  summary(formatRows(first?.results, chk.meta).join("\n"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`D1 read ล้ม: ${e.message}`);
    process.exit(1);
  });
}
