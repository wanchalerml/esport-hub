/** #chat-search (issue #207 PR 2): ค้นในห้อง — ไทย/ลาว/จีน/เวียดนาม · % _ · ชื่อไฟล์ · ไม่เจอที่ลบ · สิทธิ์ · แบ่งหน้า · เพดานโควตา · 50,000 ข้อความ · หน้าต่างรอบผลลัพธ์ */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { cleanQuery, matchRanges, queryVariants, snippet } from "../src/lib/chat-search";
import { SEARCH_DAY_ROWS, SEARCH_ROW_MAX, SEARCH_SCAN, type ChatRoom } from "../src/realtime/chat-room";
import { SEARCH_QUOTA_HUB, SEARCH_TOTAL_ROWS, SEARCH_USER_ROWS, SearchQuota } from "../src/realtime/search-quota";
import type { SearchPage, ServerMsg } from "../src/realtime/protocol";
import { startDm } from "../src/server/services/dm";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}
async function dm(a: string, b: string) {
  const [x, y] = [a, b].sort();
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
  return `dm:${await startDm(ctxOf(a), b)}`;
}
const search = (uid: string, room: string, q: string, before: number | null = null) =>
  runInDurableObject(stubOf(room), (i) => (i as unknown as ChatRoom).search(room, uid, q, before).then((v) => ({ ...v, e: null as string | null }), (e: Error) => ({ hits: [] as SearchPage["hits"], next: null, e: e.message })));
const http = async (uid: string, room: string, body: unknown) => {
  const r = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/search`, { method: "POST", headers: await headers(uid), body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as SearchPage & { error?: string } };
};
async function setup(list: string[] = ["เปิดห้อง"]) {
  const [a, b] = [await mkUser(), await mkUser()];
  const room = await dm(a, b);
  const ids: string[] = [];
  for (const content of list) ids.push((await stubOf(room).sendMessage(room, a, { content })).id);
  return { a, b, room, ids };
}

describe("กติกาคำค้น", () => {
  it("สั้นเกิน = ไม่ค้น · นับตัวอักษร Unicode · ยาวเกินถูกตัด", () => {
    for (const q of ["", " ", "a", " ก ", "😀", null, 5, {}]) expect(cleanQuery(q)).toBeNull();
    expect(cleanQuery("  ตี้ ")).toBe("ตี้");
    expect(cleanQuery("好的")).toBe("好的");
    expect([...cleanQuery("😀".repeat(500))!]).toHaveLength(64);
  });
  it("ตัดข้อความ: เห็นคำที่ค้น · ไม่ตัดกลางลิงก์ · ไม่ผ่าอีโมจิ", () => {
    const url = `https://example.com/${"x".repeat(300)}/target`;
    const s = snippet(`${"ก".repeat(200)} ${url} ${"ข".repeat(300)}`, "target");
    expect(s).toContain(url);
    expect(s.startsWith("…")).toBe(true);
    for (let i = 30; i < 50; i++) expect(snippet(`${"😀".repeat(i)}หา${"😀".repeat(100)}`, "หา")).not.toMatch(/\p{Surrogate}/u);
    expect(matchRanges("Đà NẴNG đà nẵng", "đà nẵng")).toEqual([[0, 7], [8, 15]]);
    expect(matchRanges("aaaa", "aa")).toEqual([[0, 2], [2, 4]]);
    expect(queryVariants("a%_").every((v) => v === "a%_")).toBe(true);
  });
});

describe("ค้นใน DO", () => {
  it("บางส่วนของคำ ไทย/ลาว/จีน/เกาหลี · ตัวใหญ่เล็ก · เวียดนามมีเครื่องหมาย (รวม NFD) · % _ \\ ' เป็นตัวอักษรธรรมดา · ใหม่ก่อน", async () => {
    const list = ["คืนนี้ลงแรงก์กันไหม", "ມື້ນີ້ຫຼິ້ນເກມບໍ່", "今晚一起打排位吗", "오늘 밤에 게임하자", "Good GAME everyone", "Đi Đà Nẵng nhé", "đã tới".normalize("NFD"), "ลด 50% วันนี้", "ลด 500 วันนี้", "file_name\\x", "it's ok", "fileXname"];
    const { b, room, ids } = await setup(list);
    const at = async (q: string) => (await search(b, room, q)).hits.map((h) => list[ids.indexOf(h.id)]);
    expect(await at("ลงแรงก์")).toEqual([list[0]]);
    expect(await at("ຫຼິ້ນ")).toEqual([list[1]]);
    expect(await at("排位")).toEqual([list[2]]);
    expect(await at("게임")).toEqual([list[3]]);
    expect(await at("game")).toEqual([list[4]]);
    expect(await at("đà nẵng")).toEqual([list[5]]);
    expect(await at("ĐÀ NẴNG")).toEqual([list[5]]);
    expect(await at("đã tới")).toEqual([list[6]]);
    expect(await at("0%")).toEqual([list[7]]);
    expect(await at("%%")).toEqual([]);
    expect(await at("__")).toEqual([]);
    expect(await at("e_n")).toEqual([list[9]]);
    expect(await at("\\x")).toEqual([list[9]]);
    expect(await at("t's")).toEqual([list[10]]);
    expect(await at("วันนี้")).toEqual([list[8], list[7]]);
  });

  it("ไม่เจอข้อความที่ลบ/ข้อความเดิมก่อนแก้/การ์ดสาย · เจอชื่อไฟล์ ไม่เจอชื่อข้อความเสียง", async () => {
    const { a, b, room, ids } = await setup(["ความลับหนึ่ง", "ความลับสอง"]);
    await stubOf(room).hideMessage(ids[0], a, false);
    await stubOf(room).editMessage(a, ids[1], "แก้เป็นอย่างอื่น");
    expect((await search(b, room, "ความลับ")).hits).toEqual([]);
    const f = `file/${room.replace(":", "/")}/${a}/plan.pdf`;
    const v = `file/${room.replace(":", "/")}/${a}/plan.ogg`;
    await stubOf(room).putFile(room, f, { author: a, name: "แผนทัวร์ Final.pdf", ext: "pdf", ttlMs: 1e6 }, new ArrayBuffer(8));
    await stubOf(room).putFile(room, v, { author: a, name: "final-voice.ogg", ext: "ogg", ttlMs: 1e6, voice: { dur: 1000, wave: "AQ" } }, new ArrayBuffer(8));
    const m = await stubOf(room).sendMessage(room, a, { attachments: [f] });
    await stubOf(room).sendMessage(room, a, { attachments: [v] });
    await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("INSERT INTO messages (id, author_id, content, attachments, call, created_at) VALUES ('c1', ?, 'final', '[]', '{}', 1)", a));
    const r = await search(b, room, "final");
    expect(r.hits).toEqual([{ id: m.id, seq: m.seq, author_id: a, created_at: m.created_at, file: "แผนทัวร์ Final.pdf" }]);
  });

  it("คนนอก = 403 · สั้นเกิน = 422 · ถี่เกิน = 429 · คำค้นไม่อยู่ใน log", async () => {
    const { b, room } = await setup(["สวัสดี"]);
    const x = await mkUser();
    expect((await http(x, room, { q: "สวัสดี" })).status).toBe(403);
    expect((await http(b, room, { q: "ส" })).body.error).toBe("search_too_short");
    const logs = (["log", "warn", "error", "info"] as const).map((k) => vi.spyOn(console, k));
    const ok = await http(b, room, { q: "สวัสดี" });
    expect(ok.body.hits).toHaveLength(1);
    expect(Object.keys(ok.body.hits[0]).sort()).toEqual(["author_id", "created_at", "id", "seq", "text"]);
    expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain("สวัสดี");
    logs.forEach((l) => l.mockRestore());
    let last: string | null = null;
    for (let i = 0; i < 32; i++) last = (await search(b, room, "สวัสดี")).e;
    expect(last).toBe("rate_limited");
  });

  it("ผู้เยาว์ไม่เห็นชื่อไฟล์จากคนแปลกหน้า (กติกาเดียวกับการดาวน์โหลด)", async () => {
    const [a, teen] = [await mkUser(), await mkUser({ birth: "2012-01-01", zone: "vn" })];
    const room = await dm(a, teen);
    const f = `file/${room.replace(":", "/")}/${a}/p.pdf`;
    await stubOf(room).putFile(room, f, { author: a, name: "report.pdf", ext: "pdf", ttlMs: 1e6 }, new ArrayBuffer(8));
    await stubOf(room).sendMessage(room, a, { attachments: [f] });
    expect((await http(teen, room, { q: "report" })).body.hits).toHaveLength(1);
    await env.DB.prepare("DELETE FROM friendships").run();
    expect((await http(teen, room, { q: "report" })).body.hits).toEqual([]);
  });

  it("50,000 ข้อความ: แบ่งหน้าไม่ซ้ำไม่ขาด · ค้นไม่เจอ = สแกนทีละช่วง · เวลา · เพดานต่อวัน · หน้าต่างรอบผล", async () => {
    const { a, b, room } = await setup();
    const N = 50_000;
    await runInDurableObject(stubOf(room), (_i, st) => {
      st.storage.sql.exec("DELETE FROM messages");
      st.storage.sql.exec(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${N})
         INSERT INTO messages (seq, id, author_id, content, attachments, created_at) SELECT i, 'm' || i, ?, CASE WHEN i % 1000 = 0 THEN 'เจอกันที่สนาม ' || i ELSE 'คืนนี้ลงแรงก์กันไหม สองทุ่มครึ่ง ใครมาช้าเลี้ยงชานม ' || i END, '[]', i FROM n`,
        a,
      );
    });
    const seen: number[] = [];
    let before: number | null = null;
    let rounds = 0;
    let worst = 0;
    do {
      const t = performance.now();
      const r = await search(b, room, "ที่สนาม", before);
      worst = Math.max(worst, performance.now() - t);
      expect(r.e).toBeNull();
      seen.push(...r.hits.map((h) => h.seq));
      before = r.next;
      rounds++;
    } while (before && rounds < 20);
    expect(seen).toEqual(Array.from({ length: 50 }, (_, i) => N - i * 1000));
    expect(rounds).toBeLessThanOrEqual(N / SEARCH_SCAN + 1);
    const common = await search(b, room, "คืนนี้");
    expect(common.hits).toHaveLength(30);
    const next = await search(b, room, "คืนนี้", common.next);
    expect(next.hits[0].seq).toBeLessThan(common.hits[29].seq);
    console.info(`[chat-search] 50,000 ข้อความ: ช้าสุดต่อรอบ ${worst.toFixed(0)} ms (${rounds} รอบ)`);
    expect(worst).toBeLessThan(2000);

    // หน้าต่างรอบข้อความเก่า → ถัดไป → ล่าสุด
    const win = (around?: number, after?: number) =>
      runInDurableObject(stubOf(room), (i) => (i as unknown as { windowOf(u: string, a: unknown, b: unknown, c: boolean): Promise<Extract<ServerMsg, { t: "window" }>> }).windowOf(b, around, after, true));
    const w = await win(1000);
    expect([w.messages.length, w.messages[24].seq, w.append, w.latest]).toEqual([50, 1000, false, false]);
    const w2 = await win(undefined, w.messages.at(-1)!.seq);
    expect([w2.messages[0].seq, w2.messages.length, w2.append, w2.latest]).toEqual([w.messages.at(-1)!.seq + 1, 50, true, false]);
    expect((await win(undefined, N - 3)).latest).toBe(true);
    expect((await win()).messages.at(-1)!.seq).toBe(N);
    expect((await win()).latest).toBe(true);
    expect((await win(-1, "x" as unknown as number)).latest).toBe(true);

    await runInDurableObject(stubOf(room), (_i, st) => {
      const [d, n] = st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'search_day'").one().value.split("|");
      expect(Number(n)).toBeGreaterThan(N);
      st.storage.sql.exec("UPDATE meta SET value = ? WHERE key = 'search_day'", `${d}|${SEARCH_DAY_ROWS}`);
    });
    expect((await search(b, room, "คืนนี้")).e).toBe("search_limit");
  });
});

describe("#chat-search-cap: โควตารวมทั้งระบบ + ต่อคน", () => {
  const hub = () => env.USER_HUB.get(env.USER_HUB.idFromName(SEARCH_QUOTA_HUB));
  const today = () => new Date().toISOString().slice(0, 10);
  const rows = () => runInDurableObject(hub(), (_i, st) => Object.fromEntries(st.storage.sql.exec<{ who: string; n: number }>("SELECT who, n FROM search_quota WHERE day = ?", today()).toArray().map((r) => [r.who, r.n])));
  const setUsed = async (who: string, n: number) => {
    await hub().searchReserve("warm", 1, 1); // สร้างตาราง
    await runInDurableObject(hub(), (_i, st) => st.storage.sql.exec("INSERT INTO search_quota VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET n = excluded.n", today(), who, n));
  };
  const fill = (room: string, author: string, n: number) =>
    runInDurableObject(stubOf(room), (_i, st) => {
      st.storage.sql.exec("DELETE FROM messages");
      st.storage.sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n}) INSERT INTO messages (seq, id, author_id, content, attachments, created_at) SELECT i, 'm' || i, ?, 'ข้อความ ' || i, '[]', i FROM n`, author);
    });
  /** แถวที่ห้องอ่านจริง (rowsRead) */
  const readIn = (room: string) => runInDurableObject(stubOf(room), (_i, st) => Number(st.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'search_day'").toArray()[0]?.value.split("|")[1] ?? 0));

  it("คืนส่วนที่ไม่ใช้: นับเท่าที่อ่านจริง ทั้งรวมและต่อคน · เก็บแค่วัน/คน/จำนวน", async () => {
    const { b, room } = await setup(["สวัสดี", "ลาก่อน"]);
    await setUsed("", 0);
    expect((await search(b, room, "สวัสดี")).hits).toHaveLength(1);
    const [r, read] = [await rows(), await readIn(room)];
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(20);
    expect([r[""], r[b]]).toEqual([read, read]);
    const cols = await runInDurableObject(hub(), (_i, st) => st.storage.sql.exec("SELECT * FROM search_quota LIMIT 1").columnNames);
    expect(cols).toEqual(["day", "who", "n"]);
  });

  it("ข้อความแนบไฟล์เต็ม 10 ทุกข้อความ: อ่านจริงไม่เกินที่จองต่อแถว (SEARCH_ROW_MAX)", async () => {
    const { a, b, room } = await setup();
    await runInDurableObject(stubOf(room), (_i, st) => {
      for (let i = 0; i < 3000; i++) st.storage.sql.exec("INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at) VALUES (?, ?, 'other.pdf', 'pdf', 1, 1, 1, 1)", `k${i}`, a);
      st.storage.sql.exec("DELETE FROM messages");
      for (let i = 0; i < 300; i++) st.storage.sql.exec("INSERT INTO messages (seq, id, author_id, content, attachments, created_at) VALUES (?, ?, ?, NULL, ?, 1)", i + 1, `f${i}`, a, JSON.stringify(Array.from({ length: 10 }, (_, k) => `k${i * 10 + k}`)));
    });
    expect((await search(b, room, "ไม่มีคำนี้")).e).toBeNull();
    const read = await readIn(room);
    console.info(`[chat-search-cap] แนบ 10 ไฟล์ทุกข้อความ: ${(read / 300).toFixed(1)} แถว/ข้อความ`);
    expect(read).toBeGreaterThan(300);
    expect(read).toBeLessThanOrEqual(300 * SEARCH_ROW_MAX);
  });

  it("แนบไฟล์เต็มทุกข้อความ + โควตาเหลือน้อย: หยุดก่อนช่วงที่อาจเกิน อ่านไม่เกินที่จอง · ที่เหลือค้นต่อได้", async () => {
    const { a, b, room } = await setup();
    await runInDurableObject(stubOf(room), (_i, st) => {
      for (let i = 0; i < 10; i++) st.storage.sql.exec("INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at) VALUES (?, ?, 'other.pdf', 'pdf', 1, 1, 1, 1)", `k${i}`, a);
      st.storage.sql.exec("DELETE FROM messages");
      st.storage.sql.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO messages (seq, id, author_id, content, attachments, created_at) SELECT i, 'f' || i, ?, NULL, ?, 1 FROM n", a, JSON.stringify(Array.from({ length: 10 }, (_, k) => `k${k}`)));
    });
    // พอสำหรับ 1 ช่วง (250 ข้อความ) เท่านั้น ห้องมี 4 ช่วง
    const left = 250 * SEARCH_ROW_MAX;
    await setUsed(b, SEARCH_USER_ROWS - left);
    const r = await search(b, room, "ไม่มีคำนี้");
    const read = await readIn(room);
    expect(r.e).toBeNull();
    expect(read).toBeGreaterThan(250);
    expect(read).toBeLessThanOrEqual(left);
    expect(r.next).toBe(751);
  });

  it("หลายห้องหลายคนพร้อมกันตอนใกล้เต็ม: อ่านจริงรวมไม่เกินเพดาน · ที่เหลือ = search_limit · ส่งข้อความ/โหลดห้องได้ตามปกติ", async () => {
    const left = 40_000;
    const rooms = await Promise.all(Array.from({ length: 12 }, async () => {
      const x = await setup();
      await fill(x.room, x.a, 9_000);
      return x;
    }));
    await setUsed("", SEARCH_TOTAL_ROWS - left);
    const res = await Promise.all(rooms.map((x) => search(x.b, x.room, "ไม่มีคำนี้")));
    let read = 0;
    for (const x of rooms) read += await readIn(x.room);
    expect(read).toBeGreaterThan(9_000);
    expect(read).toBeLessThanOrEqual(left);
    expect((await rows())[""]).toBe(SEARCH_TOTAL_ROWS - left + read);
    expect(new Set(res.map((r) => r.e))).toEqual(new Set([null, "search_limit"]));
    // เต็มจริง → 429 · แชทยังใช้ได้
    await setUsed("", SEARCH_TOTAL_ROWS);
    const x = rooms[0];
    const r = await http(x.b, x.room, { q: "ข้อความ" });
    expect([r.status, r.body.error]).toEqual([429, "search_limit"]);
    expect((await stubOf(x.room).sendMessage(x.room, x.a, { content: "ยังส่งได้" })).content).toBe("ยังส่งได้");
    const w = await runInDurableObject(stubOf(x.room), (i) => (i as unknown as { windowOf(u: string, a: unknown, b: unknown, c: boolean): Promise<Extract<ServerMsg, { t: "window" }>> }).windowOf(x.b, undefined, undefined, true));
    expect(w.messages.at(-1)!.content).toBe("ยังส่งได้");
    await setUsed("", 0);
  });

  it("คนเดียวหลายห้องพร้อมกัน: รวมไม่เกินเพดานต่อคน · คนอื่นยังค้นได้", async () => {
    const me = await mkUser();
    const list = await Promise.all(Array.from({ length: 6 }, async () => {
      const x = await mkUser();
      const room = await dm(x, me);
      await fill(room, x, 9_000);
      return { x, room };
    }));
    await setUsed(me, SEARCH_USER_ROWS - 25_000);
    const res = await Promise.all(list.map((l) => search(me, l.room, "ไม่มีคำนี้")));
    let read = 0;
    for (const l of list) read += await readIn(l.room);
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThanOrEqual(25_000);
    expect(res.some((r) => r.e === "search_limit")).toBe(true);
    await setUsed(me, SEARCH_USER_ROWS);
    expect((await search(me, list[0].room, "ข้อความ")).e).toBe("search_limit");
    expect((await search(list[0].x, list[0].room, "ข้อความ")).e).toBeNull();
  });

  it("ถามโควตาไม่ได้ = งดค้น 503 ไม่อ่านสักแถว · คืนไม่ได้ = นับเต็มที่จอง", async () => {
    const { b, room } = await setup(["สวัสดี"]);
    const swap = (fake: unknown) =>
      runInDurableObject(stubOf(room), (i) => {
        const o = i as unknown as { env: Record<string, unknown> };
        const was = o.env;
        o.env = Object.create(was, { USER_HUB: { value: fake } }) as Record<string, unknown>;
        return void ((globalThis as Record<string, unknown>).__was = was);
      });
    const back = () => runInDurableObject(stubOf(room), (i) => void ((i as unknown as { env: unknown }).env = (globalThis as Record<string, unknown>).__was));
    await swap({ idFromName: () => "x", get: () => ({ searchReserve: async () => Promise.reject(new Error("overloaded")) }) });
    expect((await search(b, room, "สวัสดี")).e).toBe("search_unavailable");
    const r = await http(b, room, { q: "สวัสดี" });
    expect([r.status, r.body.error]).toEqual([503, "search_unavailable"]);
    expect(await readIn(room)).toBe(0);
    await back();
    expect((await search(b, room, "สวัสดี")).hits).toHaveLength(1);
  });

  it("ข้ามวัน (UTC) = เริ่มใหม่ + ลบของเก่า · hub ของผู้ใช้เรียกไม่ได้", async () => {
    await runInDurableObject(env.USER_HUB.get(env.USER_HUB.idFromName("quota-test")), async (_i, st) => {
      const q = new SearchQuota(st.storage);
      // วันพรุ่งนี้เสมอ: alarm ที่ตั้งย้อนหลังถูกเลื่อนเป็น "ตอนนี้" (เดิมล็อกวันที่ไว้ = แดงเมื่อวันนั้นผ่านไป)
      const next = (Math.floor(Date.now() / 864e5) + 2) * 864e5;
      const d1 = next - 60_000;
      const day = (t: number) => new Date(t).toISOString().slice(0, 10);
      const g = (await q.reserve("u", 500, 1, d1))!;
      expect(g).toEqual({ day: day(d1), rows: 500 });
      expect(await st.storage.getAlarm()).toBe(next + 1000);
      expect(await q.reserve("u", SEARCH_USER_ROWS, SEARCH_USER_ROWS, d1)).toBeNull();
      expect(await q.reserve("u", SEARCH_USER_ROWS, SEARCH_USER_ROWS, d1 + 120_000)).toEqual({ day: day(next), rows: SEARCH_USER_ROWS });
      await q.sweep(d1 + 120_000);
      const left = () => st.storage.sql.exec<{ day: string }>("SELECT DISTINCT day FROM search_quota").toArray().map((x) => x.day);
      expect(left()).toEqual([day(next)]);
      q.settle("u", g, 10); // ของเมื่อวานถูกลบแล้ว = ไม่สร้างแถวใหม่
      expect(left()).toEqual([day(next)]);
      await st.storage.deleteAlarm();
    });
    await expect(runInDurableObject(env.USER_HUB.get(env.USER_HUB.idFromName("someone")), (i) => i.searchReserve("u", 1, 1))).rejects.toThrow("forbidden");
  });
});
