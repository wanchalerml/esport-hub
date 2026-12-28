/** #msg-pin-star (issue #208 PR 1): หมุดของห้อง (สิทธิ์ · ≤ 3 · ลบ/แก้/ลบบัญชี) · ดาวเห็นคนเดียว ไม่มีสำเนาเนื้อหา · ออกจากห้อง/ลบ = หาย · กติกาผู้เยาว์ · PDPA */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { readableRooms, roomAccess } from "../src/server/authz";
import type { ServerMsg } from "../src/realtime/protocol";
import type { ChatRoom } from "../src/realtime/chat-room";
import { blockUser } from "../src/server/services/blocks";
import { createGroupDm, leaveGroupDm, startDm } from "../src/server/services/dm";
import { deleteMyAccount, exportMyData } from "../src/server/services/privacy";
import * as S from "../src/server/services/servers";
import { listStars, setStar, STAR_PAGE } from "../src/server/services/stars";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
const errOf = (room: string, f: (r: ChatRoom) => Promise<unknown>) => runInDurableObject(stubOf(room), (i) => f(i as unknown as ChatRoom).then(() => null, (e: Error) => e.message));
const pinErr = (room: string, uid: string, id: string, on = true) => errOf(room, (r) => r.pin(room, uid, id, on));
const say = (room: string, uid: string, content: string) => stubOf(room).sendMessage(room, uid, { content });
async function befriend(...ids: string[]) {
  for (const p of ids) for (const q of ids) if (p < q) await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(p, q).run();
}
async function dm(a: string, b: string) {
  await befriend(a, b);
  return `dm:${await startDm(ctxOf(a), b)}`;
}
async function connect(uid: string, room: string) {
  const s = await createSession(ctxOf(uid), uid);
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}?cl=1`, { headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, Upgrade: "websocket" } });
  const ws = res.webSocket!;
  const msgs: ServerMsg[] = [];
  ws.accept();
  ws.addEventListener("message", (e) => msgs.push(JSON.parse(e.data as string)));
  const wait = async <T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true) => {
    const from = Date.now();
    while (Date.now() - from < 5000) {
      const hit = msgs.find((m) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>));
      if (hit) return hit as Extract<ServerMsg, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timeout ${t}`);
  };
  const hello = await wait("hello");
  return { ws, msgs, wait, hello };
}
async function server(owner: string, ...members: string[]) {
  const s = await S.createServer(ctxOf(owner), { name: "กิลด์", country_zone: "th" });
  const id = typeof s === "string" ? s : (s as { id: string }).id;
  for (const m of members) await env.DB.prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', 0)").bind(id, m).run();
  const c = await env.DB.prepare("SELECT id FROM channels WHERE server_id = ? ORDER BY position LIMIT 1").bind(id).first<{ id: string }>();
  return { id, channel: c!.id, room: `channel:${c!.id}` };
}

describe("ปักหมุดในห้อง", () => {
  it("1:1 ปักได้ทั้งคู่ · ทุกคนได้สด + ตอนเปิดห้อง · เกิน 3 = บอก ไม่เด้งตัวเก่า · เลิกปัก", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const m: { id: string; seq: number }[] = [];
    for (let i = 0; i < 4; i++) m.push(await say(room, a, `ข้อความ ${i}`));
    const cb = await connect(b, room);
    expect(cb.hello.pins).toBeUndefined();
    cb.ws.send(JSON.stringify({ t: "pin", id: m[0].id, on: true }));
    expect((await cb.wait("pins")).pins).toEqual([{ id: m[0].id, seq: m[0].seq, author_id: a, kind: "text", text: "ข้อความ 0" }]);
    await stubOf(room).pin(room, a, m[1].id, true);
    await stubOf(room).pin(room, a, m[1].id, true); // ซ้ำ = เหมือนเดิม
    await stubOf(room).pin(room, a, m[2].id, true);
    expect(await pinErr(room, b, m[3].id)).toBe("room_pin_limit");
    expect((await connect(a, room)).hello.pins!.map((p) => p.text)).toEqual(["ข้อความ 2", "ข้อความ 1", "ข้อความ 0"]);
    await stubOf(room).pin(room, b, m[1].id, false);
    expect((await cb.wait("pins", (x) => x.pins.length === 2 && x.pins[0].id === m[2].id)).pins.map((p) => p.id)).toEqual([m[2].id, m[0].id]);
  });

  it("แก้ = ตัวอย่างใหม่ · ลบข้อความ/ลบบัญชีผู้เขียน = หมุดหาย · ข้อความที่ลบแล้วปักไม่ได้", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const [x, y] = [await say(room, a, "เก่า"), await say(room, b, "ของบี")];
    for (const m of [x, y]) await stubOf(room).pin(room, a, m.id, true);
    const ca = await connect(a, room);
    await stubOf(room).editMessage(a, x.id, "ใหม่");
    await ca.wait("pins", (m) => m.pins.some((p) => p.text === "ใหม่"));
    await stubOf(room).hideMessage(x.id, a, false);
    await ca.wait("pins", (m) => m.pins.length === 1 && m.pins[0].id === y.id);
    expect(await pinErr(room, a, x.id)).toBe("message_deleted");
    await deleteMyAccount(ctxOf(b), "DELETE");
    await ca.wait("pins", (m) => m.pins.length === 0);
    expect(await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("SELECT * FROM pins").toArray())).toEqual([]);
  });

  it("สิทธิ์: กลุ่ม = ผู้สร้าง · ห้องเซิร์ฟเวอร์ = ผู้ดูแล · บล็อกกัน/คนนอก = ไม่ได้ · การ์ดสาย = ไม่ได้", async () => {
    const [a, b, c, out] = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    await befriend(a, b, c);
    const g = await createGroupDm(ctxOf(a), [b, c], "กลุ่ม");
    const group = `dm:${typeof g === "string" ? g : (g as { id: string }).id}`;
    const gm = await say(group, b, "ในกลุ่ม");
    expect(await pinErr(group, b, gm.id)).toBe("pin_forbidden");
    expect(await pinErr(group, out, gm.id)).toBe("room_forbidden");
    expect(await pinErr(group, a, gm.id)).toBeNull();
    expect(await pinErr(group, b, gm.id, false)).toBe("pin_forbidden");

    const sv = await server(a, b);
    const sm = await say(sv.room, b, "ในห้อง");
    expect(await pinErr(sv.room, b, sm.id)).toBe("pin_forbidden");
    expect(await pinErr(sv.room, a, sm.id)).toBeNull();

    const one = await dm(b, c);
    const om = await say(one, b, "คู่");
    await runInDurableObject(stubOf(one), (_i, st) => void st.storage.sql.exec("INSERT INTO messages (id, author_id, call, created_at) VALUES ('call1', ?, '{\"status\":\"no_answer\",\"video\":false}', 1)", b));
    expect(await pinErr(one, b, "call1")).toBe("not_pinnable");
    await blockUser(ctxOf(c), b);
    for (const u of [b, c]) expect(await pinErr(one, u, om.id)).toBe("pin_forbidden");
  });
});

describe("ติดดาว", () => {
  it("เห็นคนเดียว · รวมทุกห้อง ล่าสุดก่อน · ส่ง id ตอนเปิดห้อง · เนื้อหาไม่อยู่นอกห้อง · แก้แล้วได้ของใหม่", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const sv = await server(a, b);
    const [x, y] = [await say(room, b, "ความลับในดีเอ็ม"), await say(sv.room, a, "ประกาศ")];
    await setStar(ctxOf(a), room, x.id, true);
    await setStar(ctxOf(a), room, x.id, true);
    await setStar(ctxOf(a), sv.room, y.id, true);
    await stubOf(room).editMessage(b, x.id, "แก้แล้ว");
    const p = await listStars(ctxOf(a));
    expect(p).toMatchObject({ next: null, partial: false });
    expect(p.items.map((i) => [i.preview.text, i.mine])).toEqual([["ประกาศ", true], ["แก้แล้ว", false]]);
    expect(p.items[0].room_title).toContain("กิลด์ #");
    expect((await listStars(ctxOf(b))).items).toEqual([]);
    const hub = await runInDurableObject(env.USER_HUB.get(env.USER_HUB.idFromName(a)), (_i, st) => st.storage.sql.exec("SELECT * FROM stars").toArray());
    expect(Object.keys(hub[0]).sort()).toEqual(["at", "message_id", "n", "room"]);
    const [ca, cb] = [await connect(a, room), await connect(b, room)];
    expect((await ca.wait("stars")).ids).toEqual([x.id]);
    expect((await cb.wait("stars")).ids).toEqual([]);
    await setStar(ctxOf(a), room, x.id, false);
    expect((await listStars(ctxOf(a))).items).toHaveLength(1);
  });

  it("ลบข้อความ/ออกจากกลุ่ม/ห้องกลายเป็น 18+ = หายจากรายการ และลบดาวทิ้ง · คนนอก/ข้อความที่ลบแล้วติดดาวไม่ได้", async () => {
    const [a, b, c, teen] = [await mkUser(), await mkUser(), await mkUser(), await mkUser({ birth: birthForAge(15), zone: "global" })];
    await befriend(a, b, c);
    const g = await createGroupDm(ctxOf(a), [b, c], "กลุ่ม");
    const group = `dm:${typeof g === "string" ? g : (g as { id: string }).id}`;
    const room = await dm(a, b);
    const [x, y] = [await say(room, a, "จะลบ"), await say(group, a, "กลุ่ม")];
    await setStar(ctxOf(b), room, x.id, true);
    await setStar(ctxOf(b), group, y.id, true);
    await expect(setStar(ctxOf(c), room, x.id, true)).rejects.toThrow("room_forbidden");
    await stubOf(room).hideMessage(x.id, a, false);
    await expect(setStar(ctxOf(a), room, x.id, true)).rejects.toThrow("message_unavailable");
    expect((await listStars(ctxOf(b))).items.map((i) => i.preview.text)).toEqual(["กลุ่ม"]);
    await leaveGroupDm(ctxOf(b), group.slice(3));
    expect((await listStars(ctxOf(b))).items).toEqual([]);
    expect(await env.USER_HUB.get(env.USER_HUB.idFromName(b)).starList(null, 10)).toEqual([]);

    const sv = await server(a, teen);
    const m = await say(sv.room, a, "เดิมเปิดได้");
    await setStar(ctxOf(teen), sv.room, m.id, true);
    expect((await listStars(ctxOf(teen))).items).toHaveLength(1);
    await env.DB.prepare("UPDATE channels SET nsfw = 1 WHERE id = ?").bind(sv.channel).run();
    expect((await listStars(ctxOf(teen))).items).toEqual([]);
  });

  it("readableRooms ตรงกับ roomAccess ทุกกรณี", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    const teen = await mkUser({ birth: birthForAge(15), zone: "global" });
    const [d1, d2] = [await dm(a, b), await dm(b, c)];
    const [s1, s2] = [await server(a, b, teen), await server(c)];
    await env.DB.prepare("UPDATE channels SET nsfw = 1 WHERE id = ?").bind(s1.channel).run();
    await blockUser(ctxOf(b), a);
    const rooms = [d1, d2, s1.room, s2.room, `dm:${crypto.randomUUID()}`];
    for (const u of [a, b, c, teen]) {
      const want = [];
      for (const r of rooms) if (await roomAccess(env.DB, u, r)) want.push(r);
      expect([...(await readableRooms(env.DB, u, rooms, Date.now()))].sort()).toEqual(want.sort());
    }
  });

  it("แบ่งหน้า ไม่ซ้ำไม่ตก · เพดานต่อคน · DO ของห้องล่ม = บอก partial ไม่ลบดาว", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const ids: string[] = [];
    await runInDurableObject(stubOf(room), (_i, st) => {
      for (let i = 0; i < STAR_PAGE + 5; i++) ids.push(crypto.randomUUID());
      return ids.length && st.storage.sql.exec("SELECT 1").toArray();
    });
    await say(room, a, "เปิดห้อง");
    await runInDurableObject(stubOf(room), (_i, st) => {
      for (const id of ids) st.storage.sql.exec("INSERT INTO messages (id, author_id, content, created_at) VALUES (?, ?, ?, 1)", id, b, id);
    });
    for (const id of ids) await setStar(ctxOf(a), room, id, true);
    const p1 = await listStars(ctxOf(a));
    const p2 = await listStars(ctxOf(a), p1.next);
    expect([...p1.items, ...p2.items].map((i) => i.preview.id)).toEqual([...ids].reverse());
    expect([p1.items.length, p2.next]).toEqual([STAR_PAGE, null]);
    expect(await env.USER_HUB.get(env.USER_HUB.idFromName(a)).starAdd(room, "x", ids.length)).toBe(false);

    const real = env.CHAT_ROOM;
    const broken = { ...ctxOf(a), env: { ...env, CHAT_ROOM: { idFromName: (n: string) => real.idFromName(n), get: () => ({ starPreviews: async () => Promise.reject(new Error("down")) }) } } } as never;
    expect(await listStars(broken)).toMatchObject({ items: [], partial: true });
    expect((await listStars(ctxOf(a))).items).toHaveLength(STAR_PAGE);
  });

  it("ผู้เยาว์: คนแปลกหน้าในกลุ่ม = guard + ไม่บอกชื่อไฟล์ · เพื่อน = เห็นชื่อไฟล์ · ผู้ใหญ่ = ปกติ", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const teen = await mkUser({ birth: birthForAge(15), zone: "global" });
    await befriend(a, b, teen);
    const g = await createGroupDm(ctxOf(a), [b, teen], "กลุ่ม");
    const group = `dm:${typeof g === "string" ? g : (g as { id: string }).id}`;
    const m = await say(group, b, "เปิดห้อง");
    const key = `file/${group.replace(":", "/")}/${b}/v.pdf`;
    await runInDurableObject(stubOf(group), (_i, st) => {
      st.storage.sql.exec("INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at) VALUES (?, ?, 'ลับ.pdf', 'pdf', 1, 1, 1, ?)", key, b, Date.now() + 1e9);
      st.storage.sql.exec("INSERT INTO messages (id, author_id, attachments, created_at) VALUES ('f1', ?, ?, 2)", b, JSON.stringify([key]));
    });
    for (const u of [a, teen]) for (const id of [m.id, "f1"]) await setStar(ctxOf(u), group, id, true);
    const file = async (u: string) => (await listStars(ctxOf(u))).items.find((i) => i.preview.id === "f1")!;
    expect(await file(a)).toMatchObject({ guard: false, hide_file: false, preview: { text: "ลับ.pdf" } });
    expect(await file(teen)).toMatchObject({ guard: true, hide_file: false, preview: { text: "ลับ.pdf" } });
    await env.DB.prepare("DELETE FROM friendships WHERE user_a IN (?1, ?2) AND user_b IN (?1, ?2)").bind(b, teen).run();
    const f = await file(teen);
    expect(f).toMatchObject({ guard: true, hide_file: true });
    expect(JSON.stringify(f)).not.toContain("ลับ.pdf");
  });

  it("PDPA: ส่งออกห้อง + id + เวลา ไม่มีเนื้อหาของคนอื่น · ลบบัญชี = ดาวหายหมด", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const m = await say(room, b, "เนื้อหาของบี");
    await setStar(ctxOf(a), room, m.id, true);
    const data = await exportMyData(ctxOf(a));
    expect(data.starred_messages).toEqual([{ room, message_id: m.id, at: expect.any(Number) }]);
    expect(JSON.stringify(data)).not.toContain("เนื้อหาของบี");
    await deleteMyAccount(ctxOf(a), "DELETE");
    expect(await env.USER_HUB.get(env.USER_HUB.idFromName(a)).starList(null, 10)).toEqual([]);
  });
});

describe("#photo-multi: ยกเลิกรูปแทรกระหว่างส่ง", () => {
  it("รูปถูกลบขณะรอตรวจข้อความ = ไม่ลงข้อความที่รูปหาย", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    await say(room, a, "เปิดห้อง");
    const key = `att/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.png`;
    const err = await runInDurableObject(stubOf(room), async (i, st) => {
      st.storage.sql.exec("INSERT INTO uploads (key, created_at) VALUES (?, 1)", key);
      const r = i as unknown as { screen: (t: string) => Promise<string>; sendMessage: ChatRoom["sendMessage"] };
      r.screen = async (t) => {
        st.storage.sql.exec("UPDATE uploads SET gone = 1 WHERE key = ?", key);
        return t;
      };
      return r.sendMessage(room, a, { content: "คำบรรยาย", attachments: [key] }).then(() => null, (e: Error) => e.message);
    });
    expect(err).toBe("photo_expired");
  });
});
