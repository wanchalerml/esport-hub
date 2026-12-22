/** #push-skip-reason: migration 0054 (ตารางใหม่ล้วน) + resultFromStats */
import { describe, expect, it } from "vitest";
import { resultFromStats } from "../src/server/services/call-push-log";
import migration from "../migrations/0054_call_push_last.sql?raw";

describe("#push-skip-reason", () => {
  it("migration 0054 = CREATE TABLE ใหม่อย่างเดียว · ไม่มี ALTER/DROP/UPDATE/DELETE/INSERT · ไม่มีคอลัมน์ token/ชื่อ", () => {
    const sql = migration.replace(/^--.*$/gm, "");
    const stmts = sql.split(";").map((x) => x.trim()).filter(Boolean);
    expect(stmts).toHaveLength(1);
    expect(stmts[0]).toMatch(/^CREATE TABLE call_push_last \(/);
    expect(sql.replace(/ON DELETE CASCADE/g, "")).not.toMatch(/\b(ALTER|DROP|UPDATE|DELETE|INSERT|RENAME)\b/i);
    expect(sql).not.toMatch(/\b(token|name|caller)\b/i);
    expect(migration).toMatch(/-- @time call_push_last: exact · /);
  });

  it("resultFromStats: ok>0 = sent · ไม่มีเครื่อง = skip-no-device · ไม่งั้น fail-<รหัสแรก>", () => {
    expect(resultFromStats({ web: 1, fcm: 1, ok: 1 })).toBe("sent");
    expect(resultFromStats({ web: 0, fcm: 0, ok: 0 })).toBe("skip-no-device");
    expect(resultFromStats({ web: 0, fcm: 1, ok: 0, errors: { SENDER_ID_MISMATCH: 1 } })).toBe("fail-SENDER_ID_MISMATCH");
    expect(resultFromStats({ web: 1, fcm: 0, ok: 0 })).toBe("fail-unknown");
    expect(resultFromStats({ web: 0, fcm: 1, ok: 0, errors: { "bad code!": 1 } })).toBe("fail-unknown");
  });
});
