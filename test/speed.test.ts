/** #esport-speed: อ่าน D1 ซ้ำในคำขอเดียวใช้ผลเดิม (ล้างเมื่อเขียน) · Server-Timing · cache session สั้นแต่ออกจากระบบแล้วใช้ไม่ได้ทันที */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession, destroySession, readSession } from "../src/server/auth/session";
import { serverTiming, timeDb, type ReqStats } from "../src/server/timing";
import { ctxOf, mkUser } from "./helpers";

describe("ห่อ D1 ต่อคำขอ", () => {
  it("อ่านซ้ำแบบเดิมเป๊ะ = ถาม D1 ครั้งเดียว · ค่าต่างกัน = ถามใหม่ · ผลเป็นสำเนา (แก้แล้วไม่กระทบรอบหน้า)", async () => {
    const u = await mkUser();
    const st: ReqStats = { d1: 0, d1Ms: 0, reads: new Map() };
    const db = timeDb(env.DB, st);
    const q = "SELECT id, display_name FROM profiles WHERE id = ?";
    const a = await db.prepare(q).bind(u).first<{ display_name: string }>();
    a!.display_name = "แก้ในหน่วยความจำ";
    const b = await db.prepare(q).bind(u).first<{ display_name: string }>();
    expect(b!.display_name).not.toBe("แก้ในหน่วยความจำ");
    expect(st.d1).toBe(1);
    expect(st.dedup).toBe(1);
    await db.prepare(q).bind("someone-else").first();
    expect(st.d1).toBe(2);
  });

  it("เขียน (run/batch) = ล้าง cache → อ่านหลังเขียนเห็นค่าใหม่", async () => {
    const u = await mkUser({ name: "ก่อน" });
    const st: ReqStats = { d1: 0, d1Ms: 0, reads: new Map() };
    const db = timeDb(env.DB, st);
    const q = "SELECT display_name FROM profiles WHERE id = ?";
    expect((await db.prepare(q).bind(u).first<{ display_name: string }>())!.display_name).toBe("ก่อน");
    await db.prepare("UPDATE profiles SET display_name = 'หลัง' WHERE id = ?").bind(u).run();
    expect((await db.prepare(q).bind(u).first<{ display_name: string }>())!.display_name).toBe("หลัง");
    await db.batch([db.prepare("UPDATE profiles SET display_name = 'batch' WHERE id = ?").bind(u)]);
    expect((await db.prepare(q).bind(u).first<{ display_name: string }>())!.display_name).toBe("batch");
    expect(serverTiming(st, 12.3, true)).toMatch(/^total;dur=12\.3, d1;dur=[\d.]+;desc="\d+ queries", cold/);
  });
});

describe("cache session", () => {
  it("ออกจากระบบ = ใช้ token เดิมไม่ได้ทันที (แม้เพิ่งอ่านเข้า cache)", async () => {
    const u = await mkUser();
    const s = await createSession(ctxOf(u), u);
    expect((await readSession(env.DB, s.token))?.userId).toBe(u);
    expect((await readSession(env.DB, s.token))?.userId).toBe(u); // จาก cache
    await destroySession(env.DB, s.token);
    expect(await readSession(env.DB, s.token)).toBeNull();
  });
});

describe("โหมดอ่านอย่างเดียวช่วงย้าย D1 (#esport-d1-apac)", () => {
  it("อ่านได้ · เขียนทุกแบบ (run/INSERT…RETURNING/batch) = 503 maintenance", async () => {
    const u = await mkUser();
    const st: ReqStats = { d1: 0, d1Ms: 0, reads: new Map(), readonly: true };
    const db = timeDb(env.DB, st);
    expect(await db.prepare("SELECT id FROM profiles WHERE id = ?").bind(u).first()).toEqual({ id: u });
    const err = async (p: () => Promise<unknown>) => {
      try {
        await p();
        return "no_error";
      } catch (e) {
        return `${(e as { code?: string }).code}/${(e as { status?: number }).status}`;
      }
    };
    expect(await err(() => db.prepare("UPDATE profiles SET display_name = 'x' WHERE id = ?").bind(u).run())).toBe("maintenance/503");
    expect(await err(() => db.prepare("INSERT INTO feedback (id, message, created_at) VALUES ('a', 'b', 0) RETURNING id").first())).toBe("maintenance/503");
    expect(await err(() => db.batch([db.prepare("DELETE FROM profiles WHERE id = ?").bind(u)]))).toBe("maintenance/503");
    expect(await env.DB.prepare("SELECT count(*) AS n FROM profiles WHERE id = ?").bind(u).first()).toEqual({ n: 1 });
  });
});
