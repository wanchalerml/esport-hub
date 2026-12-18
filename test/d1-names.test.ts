import { describe, expect, it } from "vitest";
import { D1_PREVIEW, D1_PROD, apacName, baseName, pickD1Name } from "../scripts/d1-names.mjs";
import { resolveD1 } from "../scripts/d1-read.mjs";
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
