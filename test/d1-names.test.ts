import { describe, expect, it } from "vitest";
import { D1_PREVIEW, D1_PROD, apacName, baseName, pickD1Name } from "../scripts/d1-names.mjs";
import { headerLines, latestOf, resolveD1 } from "../scripts/d1-read.mjs";
import wf from "../.github/workflows/d1-read.yml?raw";
import readSrc from "../scripts/d1-read.mjs?raw";
import cfgSrc from "../scripts/ci-wrangler-config.mjs?raw";

/** #d1-read-apac: d1-read เลือกชื่อ DB prod จากที่เดียวกับ deploy (ย้าย APAC แล้ว = -apac) · ชื่อหลุดอีก = เทสต์แดง */
const apacDb = { name: "aaiixz-arena-apac", uuid: "u-apac" };
const baseDb = { name: "aaiixz-arena", uuid: "u-base" };
const mk = (dbs: { name: string; uuid: string }[], cutover: unknown) => async (path: string) => {
  if (path.startsWith("/d1/database?name=")) return dbs.filter((d) => d.name === decodeURIComponent(path.split("=")[1]));
  if (path === "/d1/database/u-apac/query") {
    if (cutover instanceof Error) throw cutover;
    return [{ results: cutover === null ? [] : [{ state: cutover }] }];
  }
  throw new Error(`unexpected ${path}`);
};

describe("#d1-read-apac: ชื่อ DB", () => {
  it("ชื่อกลาง: prod = aaiixz-arena (+ -apac เมื่อ cutover done) · preview = esport-hub", () => {
    expect(D1_PROD).toBe("aaiixz-arena");
    expect(D1_PREVIEW).toBe("esport-hub");
    expect(baseName("production")).toBe("aaiixz-arena");
    expect(baseName("preview")).toBe("esport-hub");
    expect(apacName(D1_PROD)).toBe("aaiixz-arena-apac");
    expect(pickD1Name(D1_PROD, true)).toBe("aaiixz-arena-apac");
    expect(pickD1Name(D1_PROD, false)).toBe("aaiixz-arena");
  });

  it("resolveD1: มี -apac + cutover done = ใช้ -apac (อ่าน DB prod จริง) · note ไม่มี uuid", async () => {
    const r = await resolveD1("production", mk([baseDb, apacDb], "done"));
    expect(r.name).toBe("aaiixz-arena-apac");
    expect(r.db).toEqual(apacDb);
    expect(r.note).toContain("aaiixz-arena-apac");
    expect(r.note).toContain("cutover = done");
    expect(r.note).not.toContain("u-apac");
  });

  it("resolveD1: cutover ไม่ done / ไม่มีแถว / อ่านไม่ได้ = ตัวเดิม + บอกเหตุผล · ไม่มี -apac = ตัวเดิม", async () => {
    for (const c of ["rollback", null, new Error("no such table: _d1_cutover")]) {
      const r = await resolveD1("production", mk([baseDb, apacDb], c));
      expect(r.name).toBe("aaiixz-arena");
      expect(r.db).toEqual(baseDb);
      expect(r.note).toContain("cutover =");
    }
    const none = await resolveD1("production", mk([baseDb], "done"));
    expect(none.name).toBe("aaiixz-arena");
    expect(none.note).toContain("ไม่มี aaiixz-arena-apac");
  });

  it("preview = esport-hub (ไม่มี -apac = ตัวเดิม)", async () => {
    const r = await resolveD1("preview", mk([{ name: "esport-hub", uuid: "u-p" }], "done"));
    expect(r.name).toBe("esport-hub");
  });

  it("ไม่ฮาร์ดโค้ดชื่อ DB ซ้ำ: workflow ส่ง D1_ENV เท่านั้น · d1-read กับ ci-wrangler-config ใช้ d1-names.mjs", () => {
    expect(wf).toContain("D1_ENV: ${{ inputs.db }}");
    expect(wf).not.toMatch(/D1_NAME|'aaiixz-arena'|'esport-hub'|aaiixz-arena-apac/);
    expect(readSrc).toContain('from "./d1-names.mjs"');
    expect(readSrc).not.toMatch(/["'`]aaiixz-arena["'`]|["'`]esport-hub["'`]/);
    expect(cfgSrc).toContain('from "./d1-names.mjs"');
    expect(cfgSrc).not.toMatch(/DB_NAME = prod \? "aaiixz-arena"/);
    expect(cfgSrc).not.toMatch(/["'`]aaiixz-arena["'`]|["'`]esport-hub["'`]/);
  });

  it("ยังอ่านอย่างเดียว: ใช้ token D1 Read เดิม · ไม่มี method เขียน/ไม่เพิ่ม secret ใหม่", () => {
    expect(wf).toContain("secrets.CF_D1_READ_TOKEN");
    expect(wf).not.toContain("CLOUDFLARE_API_TOKEN:");
    expect(readSrc).toContain("checkSql(process.env.SQL)");
  });
});

describe("#d1-read-fix: บรรทัดแรก + เตือนเมื่อ migration ไม่ตรง", () => {
  it("ตรงไฟล์ล่าสุด = บรรทัดเดียว (ชื่อ DB · id 8 ตัว · migration ล่าสุด) · ไม่พิมพ์ uuid เต็ม", () => {
    const l = headerLines({ name: "aaiixz-arena-apac", uuid: "508f7855-4273-406d-8210-deae90f135d4", last: "0052_fcm_perms.sql", latest: "0052_fcm_perms.sql", env: "production" });
    expect(l).toHaveLength(1);
    expect(l[0]).toContain("aaiixz-arena-apac");
    expect(l[0]).toContain("id 508f7855");
    expect(l[0]).toContain("0052_fcm_perms.sql");
    expect(l.join("\n")).not.toContain("4273-406d");
  });
  it("ไม่ตรง/อ่านไม่ได้ = ⚠ เป็นบรรทัดแรกสุด (เช่น DB เก่าค้างที่ 0017)", () => {
    const old = headerLines({ name: "aaiixz-arena", uuid: "abcdef0123456789", last: "0017_x.sql", latest: "0052_fcm_perms.sql", env: "production" });
    expect(old[0]).toMatch(/^⚠ /);
    expect(old[0]).toContain("0052_fcm_perms.sql");
    expect(old[1]).toContain("0017_x.sql");
    expect(headerLines({ name: "x", uuid: "u", last: null, latest: "0052_a.sql", env: "production" })[0]).toMatch(/^⚠ /);
  });
  it("latestOf = ไฟล์ .sql เลขสูงสุด · ตรงกับ migrations/ จริง (อ่านผ่าน glob)", () => {
    expect(latestOf(["0001_a.sql", "0052_b.sql", "0051_c.sql", "README.md"])).toBe("0052_b.sql");
    expect(latestOf([])).toBeNull();
    const real = Object.keys(import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true })).map((k) => k.split("/").pop()!);
    const f = latestOf(real)!;
    expect(f).toMatch(/^\d{4}_.+\.sql$/);
    expect(f >= "0052_fcm_perms.sql").toBe(true);
  });
});
