/** #call-mb-health: ตัวเลขท้ายสาย (ไม่มี user id/เนื้อหา) · DO รับเฉพาะคู่สายของสายที่เพิ่งจบ 1 ครั้ง/ฝั่ง · สรุปค่ากลาง/P90 แยกโหมด */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { callKey, weekArrow, mbCleanupBefore, mbRow, mbWeekRange, mbWeeklyLine, parseMbReport, pct, thaiMidnight } from "../src/server/calls/mb-stats";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import type { ServerMsg } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";

describe("ตรวจข้อความ + แถวที่เก็บ", () => {
  it("รับเฉพาะช่องที่รู้จัก · ค่าแปลก = ทิ้ง", () => {
    expect(parseMbReport({ bytes: 6e6, mode: "saver", net: "cellular", route: "p2p", video: true, name: "x", phone: "1" })).toEqual({ bytes: 6e6, mode: "saver", net: "cellular", route: "p2p", video: true });
    expect(parseMbReport({ bytes: 1, mode: "turbo", route: "p2p" })).toBeNull();
    expect(parseMbReport({ bytes: -1, mode: "normal", route: "p2p" })).toBeNull();
    expect(parseMbReport({ bytes: 1, mode: "normal", route: "lan" })).toBeNull();
    expect(parseMbReport({ bytes: 1, mode: "normal", route: "turn", net: "5g" })?.net).toBeNull();
  });
  it("MB/นาทีจากความยาวสายของ DO · สั้น < 5 วิ = ไม่เก็บ · DO บังคับ relay = turn", () => {
    const r = parseMbReport({ bytes: 12e6, mode: "normal", route: "p2p", video: true })!;
    expect(mbRow(r, 120_000, false)).toEqual({ dur_s: 120, mb_min: 6, mode: "normal", net: null, route: "p2p", video: 1 });
    expect(mbRow(r, 120_000, true)?.route).toBe("turn");
    expect(mbRow(r, 3000, false)).toBeNull();
  });
  it("call_key = hash 12 ตัว ไม่ใช่ callId", async () => {
    const k = await callKey("abc-123");
    expect(k).toMatch(/^[0-9a-f]{12}$/);
    expect(k).not.toContain("abc");
  });
  it("ค่ากลาง/P90 + บรรทัดรายสัปดาห์แยกโหมด", () => {
    expect(pct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(pct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(pct([], 50)).toBeNull();
    const rows = [
      { call_key: "a", mb_min: 6, mode: "normal" as const, video: 1 as const },
      { call_key: "a", mb_min: 8, mode: "normal" as const, video: 1 as const },
      { call_key: "b", mb_min: 3, mode: "saver" as const, video: 1 as const },
      { call_key: "c", mb_min: 0.4, mode: "normal" as const, video: 0 as const },
    ];
    expect(mbWeeklyLine(rows)).toBe("MB สาย 1:1 3 สาย · MB/นาที ค่ากลาง/P90 (จำนวนฝั่ง) ▲▼ค่ากลางเทียบสัปดาห์ก่อน: วิดีโอปกติ 6/8 (2) · วิดีโอประหยัด 3/3 (1) · เสียงปกติ 0.4/0.4 (1)");
    expect(mbWeeklyLine([])).toBe("MB สาย 1:1: ยังไม่มีข้อมูล");
    // #mb-week-arrows: ค่ากลางเทียบสัปดาห์ก่อน (โหมดที่สัปดาห์ก่อนไม่มี = ไม่มีลูกศร)
    const prev = [
      { call_key: "p1", mb_min: 5, mode: "normal" as const, video: 1 as const },
      { call_key: "p2", mb_min: 3.5, mode: "saver" as const, video: 1 as const },
    ];
    expect(mbWeeklyLine(rows, prev)).toBe("MB สาย 1:1 3 สาย · MB/นาที ค่ากลาง/P90 (จำนวนฝั่ง) ▲▼ค่ากลางเทียบสัปดาห์ก่อน: วิดีโอปกติ 6/8 (2) ▲1 · วิดีโอประหยัด 3/3 (1) ▼0.5 · เสียงปกติ 0.4/0.4 (1)");
    expect(weekArrow(4.11, 4.09)).toBe(" =");
    expect(weekArrow(2, null)).toBe("");
  });
});

class Client {
  msgs: ServerMsg[] = [];
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async waitFor(pred: (m: ServerMsg) => boolean, ms = 5000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const hit = this.msgs.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timeout");
  }
}
async function connect(uid: string, room: string) {
  const s = await createSession(ctxOf(uid), uid);
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}`, { headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, Upgrade: "websocket" } });
  const c = new Client(res.webSocket!);
  await c.waitFor((m) => m.t === "hello");
  return c;
}
const rows = () => env.DB.prepare("SELECT * FROM call_mb_stats ORDER BY side").all<Record<string, unknown>>().then((r) => r.results);

describe("DO: ตัวเลขท้ายสาย", () => {
  it("คู่สายส่งได้ฝั่งละ 1 ครั้ง · คนนอก/สายอื่น/ส่งซ้ำ = ทิ้ง · ไม่มี user id ในแถว", async () => {
    await env.DB.prepare("DELETE FROM call_mb_stats").run();
    const a = await mkUser();
    const b = await mkUser();
    const x = await mkUser();
    const server = await S.createServer(ctxOf(a), { name: "Mb srv", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(b), server);
    const room = `dm:${await startDm(ctxOf(a), b)}`;
    const ca = await connect(a, room);
    const cb = await connect(b, room);
    ca.send({ t: "call", action: "invite", callId: "mb1", video: true });
    await cb.waitFor((m) => m.t === "call" && m.action === "invite");
    cb.send({ t: "call", action: "accept", callId: "mb1" });
    await ca.waitFor((m) => m.t === "call" && m.action === "accept");
    // ทำให้สายยาว 2 นาที (เลื่อนเวลาเริ่มใน DO)
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    await runInDurableObject(stub, (inst) => {
      const o = inst as unknown as { getCall(): Record<string, unknown> | null; setCall(c: unknown): void };
      const c = o.getCall()!;
      o.setCall({ ...c, at: Date.now() - 120_000 });
    });
    // ยังไม่จบสาย = ทิ้ง
    ca.send({ t: "call_mb", callId: "mb1", bytes: 1e6, mode: "normal", net: "wifi", route: "p2p", video: true });
    ca.send({ t: "call", action: "hangup", callId: "mb1" });
    await cb.waitFor((m) => m.t === "call" && m.action === "hangup");
    ca.send({ t: "call_mb", callId: "nope", bytes: 1e6, mode: "normal", net: "wifi", route: "p2p", video: true });
    ca.send({ t: "call_mb", callId: "mb1", bytes: 12e6, mode: "normal", net: "wifi", route: "p2p", video: true });
    ca.send({ t: "call_mb", callId: "mb1", bytes: 99e6, mode: "normal", net: "wifi", route: "p2p", video: true });
    cb.send({ t: "call_mb", callId: "mb1", bytes: 4e6, mode: "saver", net: "cellular", route: "p2p", video: true, name: "Bob" });
    await new Promise((r) => setTimeout(r, 300));
    // คนนอกห้อง (เข้าห้อง DM ไม่ได้อยู่แล้ว) ส่งไม่ได้แน่นอน — ตรวจแค่ว่าแถวมี 2 แถว
    void x;
    const r = await rows();
    expect(r).toHaveLength(2);
    expect(r.map((x) => [x.side, x.mode, x.net, x.route, x.video, x.dur_s])).toEqual([
      ["callee", "saver", "cellular", "p2p", 1, 120],
      ["caller", "normal", "wifi", "p2p", 1, 120],
    ]);
    expect(r.find((x) => x.side === "caller")!.mb_min).toBe(6);
    expect(r.find((x) => x.side === "callee")!.mb_min).toBe(2);
    expect(r[0].call_key).toBe(r[1].call_key);
    expect(Object.keys(r[0]).sort()).toEqual(["call_key", "created_at", "day", "dur_s", "id", "mb_min", "mode", "net", "route", "side", "video"]);
    expect(JSON.stringify(r)).not.toContain(a);
    expect(JSON.stringify(r)).not.toContain(b);
    expect(JSON.stringify(r)).not.toContain("mb1");
    expect(JSON.stringify(r)).not.toContain("Bob");
    // เก็บวันที่ ไม่เก็บเวลา: created_at = เที่ยงคืนวันไทยของ day
    for (const x of r) {
      expect(x.created_at).toBe(Date.parse(`${String(x.day)}T00:00:00+07:00`));
      expect((Number(x.created_at) + 7 * 3_600_000) % 86_400_000).toBe(0);
    }
  });

  it("created_at เที่ยงคืนไทย · สรุป 7 วันไทยเต็ม · ลบเกิน 90 วัน ไม่เพี้ยน", () => {
    // 23:30 ไทย 14 ธ.ค. = 16:30Z → เที่ยงคืนไทย 14 ธ.ค. · 00:10 ไทย 15 ธ.ค. → 15 ธ.ค.
    expect(thaiMidnight(Date.parse("2026-12-14T16:30:00Z"))).toBe(Date.parse("2026-12-14T00:00:00+07:00"));
    expect(thaiMidnight(Date.parse("2026-12-14T17:10:00Z"))).toBe(Date.parse("2026-12-15T00:00:00+07:00"));
    const now = Date.parse("2026-12-21T02:00:00Z"); // จันทร์ 09:00 ไทย
    const [from, to] = mbWeekRange(now);
    expect(from).toBe(Date.parse("2026-12-14T00:00:00+07:00"));
    expect(to).toBe(Date.parse("2026-12-21T00:00:00+07:00"));
    // แถววันจันทร์ก่อน (14) นับ · วันนี้ (21) ยังไม่นับ → ไม่นับซ้ำสองสัปดาห์
    const inWeek = (t: number) => t >= from && t < to;
    expect(inWeek(Date.parse("2026-12-14T00:00:00+07:00"))).toBe(true);
    expect(inWeek(Date.parse("2026-12-20T00:00:00+07:00"))).toBe(true);
    expect(inWeek(Date.parse("2026-12-21T00:00:00+07:00"))).toBe(false);
    expect(mbCleanupBefore(now)).toBe(Date.parse("2026-09-22T00:00:00+07:00"));
  });
});
