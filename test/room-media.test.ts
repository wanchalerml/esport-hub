/** #room-media (issue #208 PR 2): รูป/ไฟล์/ลิงก์ในห้อง — สิทธิ์ · ผู้เยาว์ · ที่ลบไม่ขึ้น · หมดอายุบอกว่าหมดอายุ · แบ่งหน้าไม่ซ้ำไม่ขาด · ห้องใหญ่อ่านผ่านดัชนี */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import { MEDIA_PAGE, MEDIA_SCAN, type ChatRoom } from "../src/realtime/chat-room";
import type { MediaKind, MediaPage } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
async function dm(a: string, b: string) {
  const [x, y] = [a, b].sort();
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
  return `dm:${await startDm(ctxOf(a), b)}`;
}
async function get(uid: string, room: string, kind: string, before?: number | null) {
  const s = await createSession(ctxOf(uid), uid);
  const r = await SELF.fetch(`https://example.com/api/rooms/${encodeURIComponent(room)}/shared?kind=${kind}${before ? `&before=${before}` : ""}`, { headers: { Cookie: `__Host-eh_sid=${s.token}` } });
  return { status: r.status, body: (await r.json()) as MediaPage & { error?: string } };
}
const list = (uid: string, room: string, kind: MediaKind, before: number | null = null) =>
  runInDurableObject(stubOf(room), (i) => (i as unknown as ChatRoom).mediaList(room, uid, kind, before).then((v) => ({ ...v, e: null as string | null }), (e: Error) => ({ items: [], next: null, e: e.message }) as MediaPage & { e: string | null }));
const put = (room: string, a: string, name: string, voice = false) => {
  const key = `file/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.${voice ? "ogg" : "pdf"}`;
  return stubOf(room)
    .putFile(room, key, { author: a, name, ext: voice ? "ogg" : "pdf", ttlMs: 1e6, ...(voice ? { voice: { dur: 1000, wave: "AQ" } } : {}) }, new ArrayBuffer(8))
    .then(() => key);
};
const join = (srv: string, u: string) => env.DB.prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', 0)").bind(srv, u).run();
const noBirth = (id: string) => env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(id).run();
const photoKey = (room: string, a: string) => `att/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.webp`;

describe("#room-media", () => {
  it("แยก 3 ชนิด ใหม่ก่อน · หลายรูป/หลายลิงก์ในข้อความเดียว · ข้อความเสียง/การ์ดคอนแทค/ลิงก์ที่ลบ ไม่ขึ้น · แก้ข้อความ = ตามที่แก้", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const st = stubOf(room);
    const [p1, p2] = [photoKey(room, a), photoKey(room, a)];
    await st.sendMessage(room, a, { content: "ไม่มีอะไร" });
    const photo = await st.sendMessage(room, a, { content: "ดู HTTPS://Example.com/a?b=1 กับ https://example.com/x และ https://example.com/x", attachments: [p1, p2] });
    const file = await st.sendMessage(room, a, { attachments: [await put(room, a, "ตาราง.pdf")] });
    await st.sendMessage(room, a, { attachments: [await put(room, a, "voice.ogg", true)] });
    const gone = await st.sendMessage(room, a, { content: "https://example.com/deleted" });
    await st.hideMessage(gone.id, a, false);
    const edited = await st.sendMessage(room, b, { content: "https://example.com/old" });
    await st.editMessage(b, edited.id, "https://example.com/new");
    await st.sendMessage(room, a, { content: "ftp:// ไม่ใช่ลิงก์" });

    const photos = (await get(b, room, "photo")).body;
    expect(photos.items.map((i) => [i.id, i.photos])).toEqual([[photo.id, [p1, p2]]]);
    const files = (await get(b, room, "file")).body;
    expect(files.items.map((i) => [i.id, i.files!.map((f) => f.name)])).toEqual([[file.id, ["ตาราง.pdf"]]]);
    const links = (await get(b, room, "link")).body;
    expect(links.items.map((i) => i.links)).toEqual([["https://example.com/new"], ["HTTPS://Example.com/a?b=1", "https://example.com/x"]]);
    expect(links.next).toBeNull();
    expect(links.items[0]).toEqual({ id: edited.id, seq: edited.seq, author_id: b, created_at: edited.created_at, links: ["https://example.com/new"] });

    // หมดอายุ = ยังขึ้นชื่อ + บอกว่าหมดอายุ
    await runInDurableObject(st, (_i, s) => s.storage.sql.exec("UPDATE files SET expires_at = 1"));
    expect((await get(b, room, "file")).body.items[0].files![0]).toMatchObject({ name: "ตาราง.pdf", gone: true });
    // ลบข้อความ = หายจากหน้ารวม
    await st.hideMessage(photo.id, a, false);
    expect((await get(b, room, "photo")).body.items).toEqual([]);
  });

  it("คนนอก/ไม่ล็อกอิน/ห้อง 18+ ที่ยังไม่ยืนยันอายุ = ไม่ได้ · ชนิดผิด = 422 · ถี่เกิน = งด", async () => {
    const [a, b, x, unknown] = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    await noBirth(unknown);
    const room = await dm(a, b);
    expect((await get(x, room, "photo")).status).toBe(403);
    expect((await list(x, room, "photo")).e).toBeTruthy();
    expect((await SELF.fetch(`https://example.com/api/rooms/${encodeURIComponent(room)}/shared?kind=photo`)).status).toBeGreaterThanOrEqual(401);
    expect((await get(a, room, "constructor")).body.error).toBe("invalid_kind");
    expect((await get(a, room, "voice")).status).toBe(422);

    const srv = await S.createServer(ctxOf(a), { name: "NS", country_zone: "th" });
    const ch = await S.createChannel(ctxOf(a), srv, { name: "adults" });
    await S.updateChannel(ctxOf(a), ch, { nsfw: true });
    await join(srv, unknown);
    expect((await get(unknown, `channel:${ch}`, "photo")).body.error).toBe("room_forbidden");
    expect((await get(a, `channel:${ch}`, "photo")).status).toBe(200);

    let last: string | null = null;
    for (let i = 0; i < 62; i++) last = (await list(b, room, "link")).e;
    expect(last).toBe("rate_limited");
  });

  it("ผู้เยาว์ (รวมไม่รู้อายุ) + คนแปลกหน้า: ลิงก์และชื่อไฟล์ไม่ออกจาก server · รูปมีป้ายเบลอ · เพื่อน = เห็นชื่อไฟล์ แต่ลิงก์ยังซ่อน · อยู่เซิร์ฟเวอร์เดียวกัน = เห็นหมด", async () => {
    for (const known of [true, false]) {
      const [a, teen] = [await mkUser(), await mkUser({ birth: "2012-01-01", zone: "vn" })];
      if (!known) await noBirth(teen);
      const room = await dm(a, teen);
      await stubOf(room).sendMessage(room, a, { content: "https://example.com/secret", attachments: [await put(room, a, "secret.pdf")] });
      await stubOf(room).sendMessage(room, a, { attachments: [photoKey(room, a)] });
      await stubOf(room).sendMessage(room, teen, { content: "https://example.com/mine" });
      const see = async () => ({ f: (await get(teen, room, "file")).body, l: (await get(teen, room, "link")).body, p: (await get(teen, room, "photo")).body });
      const friend = await see();
      expect(friend.f.items[0].files![0].name).toBe("secret.pdf");
      expect(friend.l.items.map((i) => i.links)).toEqual([["https://example.com/mine"], undefined]);
      expect(friend.p.items[0].guard).toBe(true);
      await env.DB.prepare("DELETE FROM friendships").run();
      const stranger = await see();
      expect(stranger.f.items).toHaveLength(1);
      expect(JSON.stringify([stranger.f, stranger.l])).not.toContain("secret");
      const adult = await get(a, room, "file");
      expect(adult.body.items[0].files![0].name).toBe("secret.pdf");
      await join(await S.createServer(ctxOf(a), { name: "NS", country_zone: "th" }), teen);
      const same = await see();
      expect([same.f.items[0].files![0].name, same.l.items[1].links, same.p.items[0].guard]).toEqual(["secret.pdf", ["https://example.com/secret"], undefined]);
    }
  });

  it("50,000 ข้อความ: แบ่งหน้าไม่ซ้ำไม่ขาด · อ่านเฉพาะแถวที่มีลิงก์ (ดัชนี) · เสียงเยอะ = มีหน้าถัดไปให้ไล่ต่อ", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    await stubOf(room).sendMessage(room, a, { content: "x" });
    const N = 50_000;
    await runInDurableObject(stubOf(room), (_i, s) => {
      s.storage.sql.exec("DELETE FROM messages");
      s.storage.sql.exec(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${N})
         INSERT INTO messages (seq, id, author_id, content, attachments, created_at) SELECT i, 'm' || i, ?, CASE WHEN i % 500 = 0 THEN 'https://example.com/' || i ELSE 'สวัสดี ' || i END, CASE WHEN i > ${N - MEDIA_SCAN - 5} THEN '["file/v"]' ELSE '[]' END, i FROM n`,
        a,
      );
      s.storage.sql.exec("INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at, dur) VALUES ('file/v', ?, 'v.ogg', 'ogg', 1, 1, 1, 9e15, 1000)", a);
    });
    const seen: number[] = [];
    let before: number | null = null;
    do {
      const r: MediaPage = await list(b, room, "link", before);
      expect(r.items.length).toBeLessThanOrEqual(MEDIA_PAGE);
      seen.push(...r.items.map((i) => i.seq));
      before = r.next;
    } while (before);
    expect(seen).toEqual(Array.from({ length: N / 500 }, (_, i) => N - i * 500));
    await runInDurableObject(stubOf(room), (_i, s) => {
      const plan = s.storage.sql.exec("EXPLAIN QUERY PLAN SELECT seq FROM messages INDEXED BY messages_media_link WHERE deleted_at IS NULL AND contact IS NULL AND instr(lower(content), '://') > 0 AND seq < 40000 ORDER BY seq DESC LIMIT 31").toArray();
      expect(JSON.stringify(plan)).toMatch(/SEARCH.*messages_media_link/);
      expect(JSON.stringify(plan)).not.toContain("TEMP B-TREE");
    });
    const v = await list(b, room, "file");
    expect(v.items).toEqual([]);
    expect(v.next).toBeGreaterThan(0);
    expect((await list(b, room, "file", v.next)).next).toBeNull();
  });
});
