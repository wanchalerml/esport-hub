/** #call-health: issue ต่อรุ่นเครื่อง (ดัง < 80% · ≥ 5 ครั้ง/7 วัน) + สรุปรายสัปดาห์ใน #android-health · GitHub จำลอง (ไม่ยิงจริง) */
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as H from "../src/server/services/call-health";
import { mkUser } from "./helpers";

type Call = { method: string; path: string; body: Record<string, unknown> | null };
let calls: Call[] = [];
let nextIssue = 500;
beforeEach(async () => {
  calls = [];
  await env.DB.batch(["DELETE FROM test_call_results", "DELETE FROM call_health_issues", "DELETE FROM call_health_runs"].map((q) => env.DB.prepare(q)));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = init?.method ?? "GET";
    const path = url.pathname.replace("/repos/wanchalerml/esport-hub", "") + url.search;
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.host !== "api.github.com") return new Response("unexpected", { status: 500 });
    if (method === "GET" && path.startsWith("/issues?labels=android-health")) return Response.json([{ number: 132 }]);
    if (method === "POST" && path === "/issues") return Response.json({ number: ++nextIssue }, { status: 201 });
    return Response.json({ ok: true });
  });
});
afterEach(() => vi.restoreAllMocks());

// จันทร์ 14 ธ.ค. 2569 (2026) 09:17 เวลาไทย = 02:17 UTC
const MON = Date.UTC(2026, 11, 14, 2, 17);
const DAY = 86_400_000;
const E = { ...env, GITHUB_ALERT_TOKEN: "test-token" } as Env;
const ctxAt = (now: number, e: Env = E) => ({ ...makeCtx(e, null), now: () => now });

let seq = 0;
async function results(uid: string, model: string, android: string, rang: (0 | 1 | null)[], at: number, perms = "1, 1, 0, 1", lat = 2000) {
  const stmts = rang.map((r) =>
    env.DB.prepare(
      `INSERT INTO test_call_results (id, user_id, call_id, model, android, app_ver, perm_notify, perm_fullscreen, perm_battery, perm_ringtone, ring_at, delivered_at, latency_ms, rang, first_run, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '1.4.0', ${perms}, ?, ?, ?, ?, 0, ?, ?)`,
    ).bind(`r${++seq}`, uid, `test-${seq}`, model, android, at, at + lat, lat, r, at, at),
  );
  await env.DB.batch(stmts);
}

describe("#call-health", () => {
  it("thClock: วันที่/จันทร์/สัปดาห์ ISO ตามเวลาไทย", () => {
    expect(H.thClock(MON)).toEqual({ day: "2026-12-14", dow: 1, hour: 9, week: "2026-W51" });
    expect(H.thClock(Date.UTC(2026, 11, 13, 20, 0)).day).toBe("2026-12-14"); // 03:00 ไทยวันจันทร์
    expect(H.thClock(Date.UTC(2027, 0, 1, 5)).week).toBe("2026-W53");
    expect(H.thClock(Date.UTC(2026, 0, 1, 5)).week).toBe("2026-W01");
  });

  it("รุ่นดัง < 80% (≥ 5 ครั้ง) → เปิด issue ป้าย call-health + push แอดมิน · วันถัดไปอัปเดต issue เดิม · กลับมา ≥ 80% = ปิด · แย่อีก = เปิดอันเดิมกลับ · ไม่มีข้อมูลส่วนตัว", async () => {
    const u = await mkUser({ name: "Secret Name" });
    await mkUser({ admin: true });
    // Samsung: 6 ครั้ง ดัง 3/6 = 50% · Pixel: 6 ครั้ง ดัง 6/6 · Xiaomi: 3 ครั้ง (ไม่ถึง 5) ดัง 0%
    await results(u, "Samsung SM-A546E", "14", [1, 1, 1, 0, 0, 0], MON - DAY);
    await results(u, "Google Pixel 8", "15", [1, 1, 1, 1, 1, 1], MON - DAY, "1, 1, 1, 1");
    await results(u, "Xiaomi 2201117TG", "13", [0, 0, 0], MON - DAY);
    const tue = MON + DAY; // ไม่ใช่วันจันทร์ = ไม่มีสรุปรายสัปดาห์
    const r1 = await H.runCallHealth(ctxAt(tue));
    expect(r1).toMatchObject({ opened: ["Samsung SM-A546E"], updated: [], closed: [], weekly: null, done: true });
    const made = calls.find((c) => c.method === "POST" && c.path === "/issues")!;
    expect(made.body).toMatchObject({ title: "[call-health] Samsung SM-A546E: สายทดสอบดัง 50%", labels: ["call-health"] });
    const body = String(made.body!.body);
    expect(body).toContain("| Android | 14 (6) |");
    expect(body).toContain("| ทดสอบ / ตอบ / ดัง | 6 / 6 / 3 (50%) |");
    expect(body).toContain("battery 6");
    expect(body).toContain("2.0 s");
    expect(body).not.toMatch(/Secret Name|@x\.test|[0-9a-f]{8}-[0-9a-f]{4}-/); // ไม่มีชื่อ/อีเมล/user id
    expect(r1.used).toBeLessThanOrEqual(H.CALL_HEALTH_BUDGET);
    // รอบชั่วโมงถัดไปวันเดียวกัน = ไม่ทำซ้ำ
    calls = [];
    expect(await H.runCallHealth(ctxAt(tue + 3600_000))).toMatchObject({ used: 0, done: true });
    expect(calls).toHaveLength(0);
    // ก่อน 08:00 เวลาไทย = ยังไม่ตรวจ
    expect(await H.runCallHealth(ctxAt(Date.UTC(2026, 11, 15, 22, 17)))).toMatchObject({ used: 0, done: false });
    // วันถัดไป: ยังแย่ → อัปเดตตัวเลขใน issue เดิม (ไม่เปิดใหม่)
    calls = [];
    await results(u, "Samsung SM-A546E", "13", [0], tue + 3600_000);
    const r2 = await H.runCallHealth(ctxAt(tue + DAY));
    expect(r2).toMatchObject({ opened: [], updated: ["Samsung SM-A546E"] });
    expect(calls).toEqual([expect.objectContaining({ method: "PATCH", path: `/issues/${nextIssue}`, body: { body: expect.stringContaining("7 / 7 / 3 (43%)") } })]);
    expect(String(calls[0].body!.body)).toContain("| Android | 14 (6), 13 (1) |");
    // กลับมา ≥ 80% → คอมเมนต์ + ปิดเอง
    await env.DB.prepare("DELETE FROM test_call_results WHERE model = 'Samsung SM-A546E'").run();
    await results(u, "Samsung SM-A546E", "14", [1, 1, 1, 1, 0], tue + 2 * DAY);
    calls = [];
    const r3 = await H.runCallHealth(ctxAt(tue + 2 * DAY + 3600_000));
    expect(r3.closed).toEqual(["Samsung SM-A546E"]);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([`POST /issues/${nextIssue}/comments`, `PATCH /issues/${nextIssue}`]);
    expect(calls[1].body).toMatchObject({ state: "closed" });
    // แย่อีก → เปิด issue เดิมกลับมา (ไม่ซ้ำต่อรุ่น)
    await results(u, "Samsung SM-A546E", "14", [0, 0, 0, 0], tue + 3 * DAY);
    calls = [];
    const r4 = await H.runCallHealth(ctxAt(tue + 3 * DAY + 3600_000));
    expect(r4.opened).toEqual(["Samsung SM-A546E"]);
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ path: `/issues/${nextIssue}`, body: { state: "open" } });
    expect(calls.filter((c) => c.method === "POST" && c.path === "/issues")).toHaveLength(0);
  });

  it("#mb-week-arrows: บรรทัด MB จันทร์มี ▲▼ ค่ากลางเทียบสัปดาห์ก่อน (created_at เที่ยงคืนไทย)", async () => {
    const u = await mkUser();
    await results(u, "Google Pixel 8", "15", [1, 1, 1, 1, 1], MON - 2 * DAY, "1, 1, 1, 1", 1000);
    const mid = (t: number) => Math.floor((t + 7 * 3600_000) / DAY) * DAY - 7 * 3600_000;
    const ins = (key: string, side: string, mb: number, mode: string, at: number) =>
      env.DB.prepare("INSERT INTO call_mb_stats (call_key, side, day, dur_s, mb_min, mode, net, route, video, created_at) VALUES (?, ?, '2026-12-10', 120, ?, ?, 'wifi', 'p2p', 1, ?)").bind(key, side, mb, mode, mid(at)).run();
    await ins("aaaaaaaaaaa1", "caller", 6, "normal", MON - 2 * DAY); // สัปดาห์นี้
    await ins("aaaaaaaaaaa2", "caller", 2, "saver", MON - 3 * DAY);
    await ins("bbbbbbbbbbb1", "caller", 5, "normal", MON - 9 * DAY); // สัปดาห์ก่อน
    await ins("bbbbbbbbbbb2", "caller", 2.5, "saver", MON - 10 * DAY);
    await ins("ccccccccccc1", "caller", 9, "normal", MON - 20 * DAY); // เก่ากว่า 2 สัปดาห์ ไม่นับ
    const r = await H.runCallHealth(ctxAt(MON));
    expect(r.weekly).toContain("MB สาย 1:1 2 สาย");
    expect(r.weekly).toContain("วิดีโอปกติ 6/6 (1) ▲1");
    expect(r.weekly).toContain("วิดีโอประหยัด 2/2 (1) ▼0.5");
    expect(r.weekly).not.toContain("\n");
    await env.DB.prepare("DELETE FROM call_mb_stats").run(); // ไม่ให้ค้างไปข้ออื่น
  });

  it("เช้าวันจันทร์: คอมเมนต์ 1 บรรทัดใน #android-health (หา issue จากป้ายครั้งเดียว แล้วจำเลข) · สัปดาห์เดียวกันไม่ซ้ำ", async () => {
    const u = await mkUser();
    await results(u, "Samsung SM-A546E", "14", [1, 1, 0, 0], MON - 2 * DAY, "1, 0, 0, 1", 4000);
    await results(u, "Google Pixel 8", "15", [1, 1, 1, 1], MON - 2 * DAY, "1, 1, 1, 1", 1000);
    const r = await H.runCallHealth(ctxAt(MON));
    expect(r.weekly).toBe("2026-W51: สายทดสอบ 8 ครั้ง · ดัง 75% (6/8) · รุ่นที่แย่สุด Samsung SM-A546E 50% (4 ครั้ง) · สิทธิ์ที่ไม่ผ่านบ่อยสุด fullscreen (4) · ถึงเครื่องเฉลี่ย 2.5 s | MB สาย 1:1: ยังไม่มีข้อมูล"); // #call-mb-health ต่อท้ายบรรทัดเดิม
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /issues?labels=android-health&state=open&per_page=1", "POST /issues/132/comments"]);
    expect(calls[1].body).toEqual({ body: r.weekly });
    expect(r.weekly).not.toContain("\n");
    calls = [];
    await H.runCallHealth(ctxAt(MON + 3600_000));
    expect(calls).toHaveLength(0);
    // สัปดาห์ถัดไป: ใช้เลข issue ที่จำไว้ (ไม่ค้นซ้ำ)
    await H.runCallHealth(ctxAt(MON + 7 * DAY));
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /issues/132/comments"]);
    expect(String(calls[0].body!.body)).toMatch(/^2026-W52: สายทดสอบ 0 ครั้ง · ดัง — /);
  });

  it("งบต่อรอบ ≤ 7: หลายรุ่นแย่พร้อมกัน → ทำบางส่วน ที่เหลือรอบชั่วโมงถัดไป · ไม่มี token = ไม่ยิง GitHub", async () => {
    const u = await mkUser();
    for (let i = 0; i < 8; i++) await results(u, `Phone M${i}`, "14", [0, 0, 0, 0, 0], MON - DAY);
    const tue = MON + DAY;
    const r1 = await H.runCallHealth(ctxAt(tue));
    expect(r1.used).toBeLessThanOrEqual(H.CALL_HEALTH_BUDGET);
    expect(r1.done).toBe(false);
    const r2 = await H.runCallHealth(ctxAt(tue + 3600_000));
    const r3 = await H.runCallHealth(ctxAt(tue + 2 * 3600_000));
    expect(r1.opened.length).toBeLessThan(8);
    expect([...r1.opened, ...r2.opened, ...r3.opened].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => `Phone M${i}`));
    expect(calls.filter((c) => c.method === "POST" && c.path === "/issues")).toHaveLength(8);
    expect(r3.done).toBe(true);
    // ไม่มี token: ไม่เรียก GitHub เลย แต่ยังบันทึกสถานะ
    await env.DB.prepare("DELETE FROM call_health_runs").run();
    await env.DB.prepare("DELETE FROM call_health_issues").run();
    calls = [];
    const r4 = await H.runCallHealth(ctxAt(tue, { ...env } as Env));
    expect(calls.filter((c) => c.path.includes("issues"))).toHaveLength(0);
    expect(r4.opened).toHaveLength(8);
  });
});
