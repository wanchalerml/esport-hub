/**
 * #thai-midnight-stats (Kelvin ac5 · แผน v32 กลุ่ม ก ข้อ ②③):
 * support_downvotes.created_at / support_unanswered.last_at เก็บแค่เที่ยงคืนไทย · หน้าแอดมินเรียงใหม่สุดก่อนในวันเดียวกัน (rowid)
 * ข้อมูลเก่า: migration 0051 ปัดเที่ยงคืนไทย ไม่ลบแถว · ระยะเก็บ (retentionDays) ยังลบถูก
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import mig0051 from "../migrations/0051_support_thai_midnight.sql?raw";
import { thaiMidnight } from "../src/server/calls/mb-stats";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as H from "../src/server/services/call-health";
import * as S from "../src/server/services/support";
import { mkUser } from "./helpers";

const DAY = 86_400_000;
const mockEnv = (extra: Partial<Env> = {}) => ({ ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1", AI_ADMIN_MONTHLY_USD: "30", ...extra }) as Env;
const isThaiMidnight = (ms: number) => (ms + 7 * 3_600_000) % DAY === 0;
async function user() {
  const id = await mkUser();
  await S.ackNotice(makeCtx(mockEnv(), id));
  return id;
}
type Ov = { downvoted: { id: string; created_at: number }[]; unanswered: { id: string; last_at: number }[] };

describe("#thai-midnight-stats: คิวแอดมิน support เก็บแค่วัน (เที่ยงคืนไทย)", () => {
  it("แถวใหม่: 👎 created_at + คำถามที่ตอบไม่ได้ last_at = เที่ยงคืนไทยของวันนี้", async () => {
    const e = mockEnv();
    const uid = await user();
    const before = thaiMidnight(Date.now());
    const evs: S.AskEvent[] = [];
    await S.askSupport(makeCtx(e, uid), { text: "ระบบจัดอันดับ qmidn ทำงานยังไง", lang: "th" }, (x) => evs.push(x));
    const done = evs.find((x) => x.t === "done") as Extract<S.AskEvent, { t: "done" }>;
    await S.rateMessage(makeCtx(e, uid), done.message!.id as string, -1);
    const after = thaiMidnight(Date.now());
    const un = (await env.DB.prepare("SELECT last_at FROM support_unanswered WHERE question LIKE '%qmidn%'").first<{ last_at: number }>())!;
    const dv = (await env.DB.prepare("SELECT created_at FROM support_downvotes WHERE message_id = ?").bind(done.message!.id).first<{ created_at: number }>())!;
    for (const t of [un.last_at, dv.created_at]) {
      expect(isThaiMidnight(t)).toBe(true);
      expect([before, after]).toContain(t);
    }
    await env.DB.prepare("DELETE FROM support_unanswered WHERE question LIKE '%qmidn%'").run();
    await env.DB.prepare("DELETE FROM support_downvotes WHERE message_id = ?").bind(done.message!.id).run();
  });

  it("หน้าแอดมิน: วันเดียวกัน → แถวที่เข้าทีหลังขึ้นก่อน (rowid DESC ไม่ใช่ id ที่เป็น uuid)", async () => {
    const admin = await mkUser({ admin: true });
    const day = thaiMidnight(Date.now());
    // id เรียงตัวอักษรกลับกับลำดับที่เข้า เพื่อพิสูจน์ว่าไม่ได้เรียงด้วย id
    await env.DB.prepare("INSERT INTO support_downvotes (id, message_id, question, answer, created_at) VALUES ('zz-tm-first', 'tm-m1', 'q1', 'a1', ?)").bind(day).run();
    await env.DB.prepare("INSERT INTO support_downvotes (id, message_id, question, answer, created_at) VALUES ('aa-tm-second', 'tm-m2', 'q2', 'a2', ?)").bind(day).run();
    await env.DB.prepare("INSERT INTO support_unanswered (id, question, lang, count, last_at) VALUES ('zz-tm-first', 'tm q1', 'th', 99, ?)").bind(day).run();
    await env.DB.prepare("INSERT INTO support_unanswered (id, question, lang, count, last_at) VALUES ('aa-tm-second', 'tm q2', 'th', 99, ?)").bind(day).run();
    const ov = (await S.adminSupportOverview(makeCtx(mockEnv(), admin))) as unknown as Ov;
    expect(ov.downvoted.map((d) => d.id).filter((id) => id.includes("-tm-"))).toEqual(["aa-tm-second", "zz-tm-first"]);
    expect(ov.unanswered.map((d) => d.id).filter((id) => id.includes("-tm-"))).toEqual(["aa-tm-second", "zz-tm-first"]);
    await env.DB.prepare("DELETE FROM support_downvotes WHERE id LIKE '%-tm-%'").run();
    await env.DB.prepare("DELETE FROM support_unanswered WHERE id LIKE '%-tm-%'").run();
  });

  it("migration 0051: ปัดข้อมูลเก่าเป็นเที่ยงคืนไทย · ไม่ลบแถว · รันซ้ำค่าไม่เปลี่ยน", async () => {
    // 2026-12-15 23:30 ไทย = 16:30Z → เที่ยงคืนไทย 15 ธ.ค. = 2026-12-14T17:00Z · 00:10 ไทย 16 ธ.ค. → 16 ธ.ค.
    const late = Date.parse("2026-12-15T16:30:00Z");
    const early = Date.parse("2026-12-15T17:10:00Z");
    await env.DB.prepare("INSERT INTO support_downvotes (id, message_id, question, answer, created_at) VALUES ('mig-a', 'mig-m1', 'q', 'a', ?), ('mig-b', 'mig-m2', 'q', 'a', ?)").bind(late, early).run();
    await env.DB.prepare("INSERT INTO support_unanswered (id, question, lang, count, last_at) VALUES ('mig-a', 'mig q1', 'th', 1, ?), ('mig-b', 'mig q2', 'th', 1, ?)").bind(late, early).run();
    const uid = await mkUser();
    // ① test_call_results: ring 23:30 ไทย · ถึงเครื่องหลังเที่ยงคืน 2.4 วิ · latency_ms เดิมต้องคงอยู่
    await env.DB.prepare(
      "INSERT INTO test_call_results (id, user_id, call_id, model, ring_at, delivered_at, latency_ms, created_at, updated_at) VALUES ('mig-t', ?, 'test-mig', 'Pixel', ?, ?, 2400, ?, ?)",
    ).bind(uid, late, late + 2400, late + 1000, early).run();
    const readT = () => env.DB.prepare("SELECT ring_at, delivered_at, latency_ms, created_at, updated_at FROM test_call_results WHERE id = 'mig-t'").first();
    const stmts = mig0051
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(stmts).toHaveLength(3);
    const run = async () => {
      for (const s of stmts) await env.DB.prepare(s).run();
    };
    const read = async () => [
      ...(await env.DB.prepare("SELECT id, created_at AS t FROM support_downvotes WHERE id LIKE 'mig-%' ORDER BY id").all<{ id: string; t: number }>()).results,
      ...(await env.DB.prepare("SELECT id, last_at AS t FROM support_unanswered WHERE id LIKE 'mig-%' ORDER BY id").all<{ id: string; t: number }>()).results,
    ];
    await run();
    const once = await read();
    expect(once.map((r) => r.t)).toEqual([
      Date.parse("2026-12-14T17:00:00Z"),
      Date.parse("2026-12-15T17:00:00Z"),
      Date.parse("2026-12-14T17:00:00Z"),
      Date.parse("2026-12-15T17:00:00Z"),
    ]);
    expect(once.map((r) => r.t)).toEqual([thaiMidnight(late), thaiMidnight(early), thaiMidnight(late), thaiMidnight(early)]);
    expect(await readT()).toEqual({ ring_at: thaiMidnight(late), delivered_at: null, latency_ms: 2400, created_at: thaiMidnight(late), updated_at: thaiMidnight(early) });
    const onceT = await readT();
    await run();
    expect(await read()).toEqual(once);
    expect(await readT()).toEqual(onceT);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM test_call_results WHERE id = 'mig-t'").first()).toEqual({ n: 1 }); // ไม่ลบแถว
    await env.DB.prepare("DELETE FROM test_call_results WHERE id = 'mig-t'").run();
    await env.DB.prepare("DELETE FROM support_downvotes WHERE id LIKE 'mig-%'").run();
    await env.DB.prepare("DELETE FROM support_unanswered WHERE id LIKE 'mig-%'").run();
  });

  it("ระยะเก็บ 7 / 30 วัน ยังลบถูกหลังปัดเที่ยงคืน", async () => {
    const admin = await mkUser({ admin: true });
    const now = Date.now();
    for (const days of [7, 30]) {
      const e = mockEnv({ AI_ADMIN_RETENTION_DAYS: String(days) } as Partial<Env>);
      const keep = thaiMidnight(now - (days - 1) * DAY);
      const drop = thaiMidnight(now - (days + 1) * DAY);
      await env.DB.prepare("INSERT INTO support_downvotes (id, message_id, question, answer, created_at) VALUES ('ret-keep', 'ret-m1', 'q', 'a', ?), ('ret-drop', 'ret-m2', 'q', 'a', ?)").bind(keep, drop).run();
      await env.DB.prepare("INSERT INTO support_unanswered (id, question, lang, count, last_at) VALUES ('ret-keep', 'ret q1', 'th', 1, ?), ('ret-drop', 'ret q2', 'th', 1, ?)").bind(keep, drop).run();
      await S.cleanupSupport({ ...makeCtx(e, admin), now: () => now });
      const dv = (await env.DB.prepare("SELECT id FROM support_downvotes WHERE id LIKE 'ret-%'").all<{ id: string }>()).results.map((r) => r.id);
      const un = (await env.DB.prepare("SELECT id FROM support_unanswered WHERE id LIKE 'ret-%'").all<{ id: string }>()).results.map((r) => r.id);
      expect(dv).toEqual(["ret-keep"]);
      expect(un).toEqual(["ret-keep"]);
      await env.DB.prepare("DELETE FROM support_downvotes WHERE id LIKE 'ret-%'").run();
      await env.DB.prepare("DELETE FROM support_unanswered WHERE id LIKE 'ret-%'").run();
    }
  });

  it("call-health: สถิติสายทดสอบ = 7 วันไทยรวมวันนี้ · ค่าเฉลี่ย latency ยังถูกหลังปัดเที่ยงคืน", async () => {
    await env.DB.prepare("DELETE FROM test_call_results").run();
    const uid = await mkUser();
    // อังคาร 22 ธ.ค. 2569 10:00 ไทย
    const now = Date.UTC(2026, 11, 22, 3, 0);
    const today = thaiMidnight(now);
    const add = (id: string, at: number, lat: number | null) =>
      env.DB.prepare(
        "INSERT INTO test_call_results (id, user_id, call_id, model, android, ring_at, delivered_at, latency_ms, rang, created_at, updated_at) VALUES (?, ?, ?, 'Pixel 8', '15', ?, NULL, ?, 1, ?, ?)",
      ).bind(id, uid, `test-${id}`, at, lat, at, at).run();
    await add("hw-today", today, 1000); // วันนี้ (เช้าก่อนตรวจ)
    await add("hw-6d", today - 6 * DAY, 3000); // ขอบล่าง 7 วันไทย = นับ
    await add("hw-7d", today - 7 * DAY, 9000); // 8 วันก่อน = ไม่นับ
    await add("hw-null", today - DAY, null); // ไม่มีเวลาถึงเครื่อง = ไม่ถ่วงค่าเฉลี่ย
    expect(H.healthSince(now)).toBe(today - 6 * DAY);
    const st = await H.modelStats(env.DB, now);
    expect(st).toHaveLength(1);
    expect(st[0]).toMatchObject({ model: "Pixel 8", tests: 3, avgLatencyMs: 2000 });
    await env.DB.prepare("DELETE FROM test_call_results").run();
  });
});
