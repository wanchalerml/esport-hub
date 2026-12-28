/** #chat-search (issue #207 PR 2): ค้นในห้อง — ไทย/ลาว/จีน/เวียดนาม · % _ · ชื่อไฟล์ · ไม่เจอที่ลบ · สิทธิ์ · แบ่งหน้า · เพดานโควตา · 50,000 ข้อความ · หน้าต่างรอบผลลัพธ์ */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { cleanQuery, matchRanges, queryVariants, snippet } from "../src/lib/chat-search";
import { SEARCH_DAY_ROWS, SEARCH_SCAN, type ChatRoom } from "../src/realtime/chat-room";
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
