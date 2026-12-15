/** #data-inventory + #data-time-rule (Kelvin ac5 15 ธ.ค. 20:12 ไอเดีย 2+3) */
import { describe, expect, it } from "vitest";
import { LEGACY_TIME_TABLES, parseMigrations, undeclaredTimeTables } from "../src/server/data-inventory";
import { DATA_INVENTORY } from "../src/server/data-inventory.gen";

const raw = import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const files = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.split("/").pop()!, v]));
const inv = parseMigrations(files);

describe("#data-inventory: ข้อมูลที่เราเก็บ (จาก migrations)", () => {
  it("ไฟล์ที่หน้าแอดมินใช้ตรงกับ migrations ปัจจุบัน (ไม่ตรง = รัน pnpm data:inventory)", () => {
    expect(DATA_INVENTORY).toEqual(inv);
  });
  it("อ่านโครงสร้างถูก: ตารางหลักมีครบ · ADD COLUMN ต่อท้าย · ไม่มีข้อมูลผู้ใช้", () => {
    const users = inv.find((t) => t.name === "feedback")!;
    expect(users.columns).toEqual(expect.arrayContaining(["user_id", "message", "group_id", "state_at"]));
    expect(users.userCols).toEqual(["user_id"]);
    expect(inv.find((t) => t.name === "sessions")?.timeCols).toEqual(expect.arrayContaining(["created_at", "expires_at"]));
    expect(JSON.stringify(DATA_INVENTORY)).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}|INSERT INTO/i);
  });
  it("DROP / RENAME / ประกาศ @time อ่านถูก", () => {
    const t = parseMigrations({
      "0001_a.sql": "CREATE TABLE a (id TEXT PRIMARY KEY, user_id TEXT, created_at INTEGER NOT NULL);\nCREATE TABLE gone (id TEXT);",
      "0002_b.sql": "-- @time a2: thai-day · สถิติรายวัน เก็บแค่วัน\nCREATE TABLE a_new (id TEXT, user_id TEXT, created_at INTEGER, CHECK (id <> ''));\nDROP TABLE a;\nALTER TABLE a_new RENAME TO a2;\nDROP TABLE gone;",
    });
    expect(t.map((x) => x.name)).toEqual(["a2"]);
    expect(t[0]).toMatchObject({ columns: ["id", "user_id", "created_at"], userCols: ["user_id"], timeCols: ["created_at"], time: { mode: "thai-day", why: "สถิติรายวัน เก็บแค่วัน", file: "0002_b.sql" }, legacy: false });
    expect(undeclaredTimeTables(t)).toEqual([]);
    expect(undeclaredTimeTables(parseMigrations({ "0001_x.sql": "CREATE TABLE x (user_id TEXT, seen_at INTEGER);" }))).toEqual(["x"]);
  });
});

describe("#data-time-rule: ตารางใหม่ที่มี user_id + *_at ต้องประกาศเหตุผลเก็บเวลา", () => {
  it("ทุกตารางที่มีผู้ใช้ + เวลา = อยู่ในรายการเดิม หรือมี -- @time <ตาราง>: exact|thai-day · <เหตุผล>", () => {
    expect(undeclaredTimeTables(inv)).toEqual([]);
  });
  it("รายการเดิมห้ามโต: มีแค่ตารางที่มีอยู่จริงและมีผู้ใช้ + เวลา (41 ตาราง ณ 15 ธ.ค. 2569)", () => {
    expect(LEGACY_TIME_TABLES).toHaveLength(41);
    for (const name of LEGACY_TIME_TABLES) {
      const t = inv.find((x) => x.name === name);
      expect(t, name).toBeTruthy();
      expect(t!.userCols.length && t!.timeCols.length, name).toBeTruthy();
    }
  });
});
