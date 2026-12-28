/** #msg-reply + #msg-react (issue #207 PR 1): ตัวอย่างต้นฉบับจาก server · ลบ/แก้ = เปลี่ยนทันที · อีโมจิจริง 1 ตัว/คน · สิทธิ์ · บล็อกกันไม่เห็นกัน · ไม่นับยังไม่อ่าน · PDPA (push อยู่ใน call-push.test.ts) */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { isOneEmoji, MORE_REACTIONS, QUICK_REACTIONS } from "../src/lib/reactions";
import { quoteText, replyPreview, REPLY_TEXT_MAX } from "../src/lib/reply-preview";
import type { Message, ServerMsg } from "../src/realtime/protocol";
import type { ChatRoom } from "../src/realtime/chat-room";
import { blockUser } from "../src/server/services/blocks";
import { createGroupDm, startDm } from "../src/server/services/dm";
import * as Mod from "../src/server/services/moderation";
import { deleteMyAccount, exportMyData } from "../src/server/services/privacy";
import { submitReport } from "../src/server/services/reports";
import * as S from "../src/server/services/servers";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
/** ข้อผิดพลาดใน DO (เรียกในตัว ไม่ข้าม RPC → ไม่มี unhandled rejection) */
const inRoom = <T>(room: string, f: (r: ChatRoom) => Promise<T>) => runInDurableObject(stubOf(room), (i) => f(i as unknown as ChatRoom).then((v) => ({ v, e: null as string | null }), (e: Error) => ({ v: null as T | null, e: e.message })));
const errOf = async (room: string, f: (r: ChatRoom) => Promise<unknown>) => (await inRoom(room, f)).e;
async function befriend(...ids: string[]) {
  for (const p of ids) for (const q of ids) if (p < q) await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(p, q).run();
}
async function dm(a: string, b: string) {
  await befriend(a, b);
  return `dm:${await startDm(ctxOf(a), b)}`;
}
const hist = (uid: string, room: string): Promise<Message[]> => stubOf(room).historyFor(room, uid, null, true) as Promise<Message[]>;
const one = async (uid: string, room: string, id: string) => (await hist(uid, room)).find((m) => m.id === id)!;

class Client {
  msgs: ServerMsg[] = [];
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async waitFor<T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true) {
    const start = Date.now();
    while (Date.now() - start < 5000) {
      const hit = this.msgs.find((m) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>));
      if (hit) return hit as Extract<ServerMsg, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timeout waiting for ${t}`);
  }
}
async function connect(uid: string, room: string) {
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}?cl=1`, { headers: { ...(await headers(uid)), Upgrade: "websocket" } });
  if (!res.webSocket) throw new Error(`ws ${res.status}`);
  const c = new Client(res.webSocket);
  await c.waitFor("hello");
  return c;
}

describe("ตัวอย่างต้นฉบับ (replyPreview)", () => {
  const base = { id: "m", seq: 7, author_id: "a", content: null, attachments: [], sticker_id: null, reply_to: null, edited_at: null, deleted_at: null, created_at: 0 } satisfies Message;
  const voice = { key: "file/dm/x/a/v.ogg", name: "v", ext: "ogg", size: 1, expires_at: 9, gone: false, voice: { dur: 4200, wave: "AQ" } };
  it("ทุกชนิด · ตัดความยาวโดยไม่ผ่าอีโมจิ · ลบแล้ว = ไม่มีเนื้อหา · คอนแทคไม่บอกชื่อ", () => {
    expect(replyPreview({ ...base, content: "  a\n\n b " })).toEqual({ id: "m", seq: 7, author_id: "a", kind: "text", text: "a b" });
    expect([...replyPreview({ ...base, content: "😀".repeat(400) }).text!]).toHaveLength(REPLY_TEXT_MAX);
    expect(replyPreview({ ...base, content: "ดูนี่", attachments: ["att/dm/x/a/1.png", "att/dm/x/a/2.png"] })).toMatchObject({ kind: "photo", key: "att/dm/x/a/1.png", text: "ดูนี่" });
    expect(replyPreview({ ...base, attachments: [voice.key], files: [voice] })).toMatchObject({ kind: "voice", dur: 4200 });
    expect(replyPreview({ ...base, attachments: ["file/dm/x/a/p.pdf"], files: [{ ...voice, voice: undefined, name: "plan.pdf" }] })).toMatchObject({ kind: "file", text: "plan.pdf" });
    expect(replyPreview({ ...base, sticker_id: "s1" })).toMatchObject({ kind: "sticker", sticker_id: "s1" });
    expect(replyPreview({ ...base, location: { lat: 1, lng: 2, acc: 3 } })).toEqual({ id: "m", seq: 7, author_id: "a", kind: "location" });
    expect(replyPreview({ ...base, content: "👤 คอนแทค", contact: { id: "u9" } })).toEqual({ id: "m", seq: 7, author_id: "a", kind: "contact" });
    expect(replyPreview({ ...base, content: "ลับ", attachments: ["att/x.png"], deleted_at: 5 })).toEqual({ id: "m", seq: 7, author_id: "a", kind: "text", deleted: true });
  });
});

describe("quoteText: กติกาผู้เยาว์/คนแปลกหน้าเดียวกับข้อความเต็ม", () => {
  it("ซ่อนลิงก์ · ไม่บอกชื่อไฟล์ · ลบแล้วไม่มีเนื้อหา", () => {
    const open = { guard: false, hideFile: false };
    const p = { id: "m", kind: "text" as const, text: "ดู https://bad.example/x กับ HTTP://bad.example" };
    expect(quoteText(p, open, "[ลิงก์]")).toBe(p.text);
    expect(quoteText(p, { guard: true, hideFile: true }, "[ลิงก์ $& ]")).toBe("ดู [ลิงก์ $& ] กับ [ลิงก์ $& ]");
    expect(quoteText({ id: "m", kind: "file", text: "ลับ.pdf" }, open, "")).toBe("ลับ.pdf");
    expect(quoteText({ id: "m", kind: "file", text: "ลับ.pdf" }, { guard: true, hideFile: true }, "")).toBeNull();
    expect(quoteText({ ...p, deleted: true }, open, "")).toBeNull();
  });
});

describe("#msg-reply", () => {
  it("ตัวอย่างมากับข้อความ · แก้ต้นฉบับ = ตัวอย่างใหม่ · ลบ = ไม่มีเนื้อหาทันที (สด + ประวัติ)", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const src = await stubOf(room).sendMessage(room, a, { content: "ความลับแรก" });
    const cb = await connect(b, room);
    cb.send({ t: "send", nonce: "n-reply-1", content: "ตอบแล้ว", reply_to: src.id });
    const live = (await cb.waitFor("message", (m) => m.message.content === "ตอบแล้ว")).message;
    expect(live.reply).toEqual({ id: src.id, seq: src.seq, author_id: a, kind: "text", text: "ความลับแรก" });
    await stubOf(room).editMessage(a, src.id, "แก้แล้ว");
    expect((await cb.waitFor("reply_src", (m) => m.reply.text === "แก้แล้ว")).reply.id).toBe(src.id);
    expect((await one(b, room, live.id)).reply!.text).toBe("แก้แล้ว");
    await stubOf(room).hideMessage(src.id, a, false);
    await cb.waitFor("reply_src", (m) => !!m.reply.deleted);
    expect((await one(b, room, live.id)).reply).toEqual({ id: src.id, seq: src.seq, author_id: a, kind: "text", deleted: true });
    expect(JSON.stringify(await hist(b, room))).not.toContain("แก้แล้ว");
    // ตอบกลับข้อความที่เพิ่งถูกลบ = ส่งได้ (คิวออฟไลน์ไม่ค้าง) แต่ไม่มีเนื้อหาเดิม
    const late = await stubOf(room).sendMessage(room, b, { content: "ช้าไป", reply_to: src.id });
    expect(late.reply).toMatchObject({ deleted: true });
    // ลบข้อความที่ตอบ = ตัวอย่างหายด้วย
    await stubOf(room).hideMessage(live.id, b, false);
    expect((await one(a, room, live.id)).reply).toBeUndefined();
  });

  it("ต้นฉบับที่ไม่มีใครตอบ: แก้/ลบ ไม่ส่ง reply_src · id ห้องอื่น/ไม่มีจริง/การ์ดสาย/ผิดชนิด = invalid_reply", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const other = await dm(a, c);
    const secret = await stubOf(other).sendMessage(other, c, { content: "ห้องอื่น" });
    const plain = await stubOf(room).sendMessage(room, a, { content: "x" });
    await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("INSERT INTO messages (id, author_id, attachments, call, created_at) VALUES ('call-1', ?, '[]', '{\"status\":\"no_answer\",\"video\":false}', 1)", a));
    for (const reply_to of [secret.id, "nope", "call-1", 5 as unknown as string]) expect(await errOf(room, (r) => r.sendMessage(room, b, { content: "y", reply_to }))).toBe("invalid_reply");
    const cb = await connect(b, room);
    await stubOf(room).editMessage(a, plain.id, "x2");
    await cb.waitFor("update");
    expect(cb.msgs.some((m) => m.t === "reply_src")).toBe(false);
  });

  it("เจ้าของต้นฉบับลบบัญชี = ตัวอย่างเป็น 'ถูกลบ' ไม่มีเนื้อหา · รายงานข้อความตอบกลับไม่พ่วงเนื้อหาของคนอื่น · ส่งต่อไม่พ่วงการตอบกลับ", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const dst = await dm(b, c);
    const src = await stubOf(room).sendMessage(room, a, { content: "ของคนที่จะลบบัญชี" });
    const re = await stubOf(room).sendMessage(room, b, { content: "ตอบ", reply_to: src.id });
    await submitReport(ctxOf(a), { target_type: "message", target_id: re.id, room, reason: "spam" });
    const snap = (await env.DB.prepare("SELECT snapshot FROM reports WHERE target_id = ?").bind(re.id).first<{ snapshot: string }>())!.snapshot;
    expect(snap).toContain("ตอบ");
    expect(snap).not.toContain("ของคนที่จะลบบัญชี");
    const f = await SELF.fetch(`${ORIGIN}/api/forward`, { method: "POST", headers: { ...(await headers(b)), "Content-Type": "application/json" }, body: JSON.stringify({ from: room, id: re.id, to: [{ room: dst, nonce: crypto.randomUUID() }] }) });
    expect(f.status).toBe(200);
    const fwd = (await hist(c, dst)).find((m) => m.forwarded)!;
    expect(fwd.reply_to).toBeNull();
    expect(fwd.reply).toBeUndefined();
    await deleteMyAccount(ctxOf(a), "DELETE");
    const left = await runInDurableObject(stubOf(room), (i) => (i as unknown as ChatRoom).history(null));
    expect(left.find((m) => m.id === re.id)!.reply).toEqual({ id: src.id, kind: "text", deleted: true });
  });

  it("แตะตัวอย่าง: history + to = ได้ช่วงใหญ่ขึ้นแต่ไม่เกิน 200 · ไม่ส่ง to = 50 เหมือนเดิม · เนื้อหายาวมากไม่ทำให้ข้อความ WebSocket บวม", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    await stubOf(room).sendMessage(room, a, { content: "เปิดห้อง" });
    await runInDurableObject(stubOf(room), (_i, st) => {
      for (let i = 0; i < 400; i++) st.storage.sql.exec("INSERT INTO messages (id, author_id, content, attachments, created_at) VALUES (?, ?, ?, '[]', ?)", `h${i}`, a, i < 200 ? "ก".repeat(4000) : `m${i}`, i + 1);
    });
    const c = await connect(b, room);
    const get = async (m: object) => {
      c.msgs = [];
      c.send({ t: "history", ...m });
      return (await c.waitFor("history")).messages;
    };
    expect(await get({ before: 402 })).toHaveLength(50);
    expect(await get({ before: 402, to: 395 })).toHaveLength(50);
    expect((await get({ before: 402, to: 320 })).some((m) => m.seq === 320)).toBe(true);
    expect(await get({ before: 402, to: 1 })).toHaveLength(200);
    const fat = await get({ before: 202, to: 1 });
    expect(fat.length).toBeGreaterThanOrEqual(50);
    expect(new TextEncoder().encode(JSON.stringify(fat)).length).toBeLessThan(1_000_000);
    for (const to of ["x", -1.5, 9999]) expect(await get({ before: 402, to })).toHaveLength(50);
  });
});

describe("#msg-react", () => {
  it("อีโมจิจริง 1 ตัวเท่านั้น · ทุกตัวในชุดที่ให้เลือกผ่าน", () => {
    for (const e of [...QUICK_REACTIONS, ...MORE_REACTIONS, "👨‍👩‍👧‍👦", "🇹🇭", "👍🏽", "1️⃣"]) expect(isOneEmoji(e), e).toBe(true);
    expect(new Set([...QUICK_REACTIONS, ...MORE_REACTIONS]).size).toBe(QUICK_REACTIONS.length + MORE_REACTIONS.length);
    for (const e of ["", "a", "1", "ก", "👍👍", "👍 ", "❤", "<b>", "👍a", null, 5, {}, "👍".repeat(50)]) expect(isOneEmoji(e), String(e)).toBe(false);
  });

  it("1 คน 1 อีโมจิ · เปลี่ยน/เอาออก · ยอดรวม + me ต่อคน (สด + hello + HTTP) · ไม่ขยับรายการแชท/ยังไม่อ่าน", async () => {
    const [a, b] = [await mkUser({ name: "Aa" }), await mkUser({ name: "Bb" })];
    const room = await dm(a, b);
    const m = await stubOf(room).sendMessage(room, a, { content: "hi" });
    await stubOf(room).flushNow();
    const before = await env.DB.prepare("SELECT last_message_at, last_preview, last_author FROM dm_threads WHERE id = ?").bind(room.slice(3)).first();
    const [ca, cb] = [await connect(a, room), await connect(b, room)];
    cb.send({ t: "react", id: m.id, emoji: "👍" });
    expect((await ca.waitFor("react")).reactions).toEqual({ n: 1, top: ["👍"] });
    expect((await cb.waitFor("react")).reactions).toEqual({ n: 1, top: ["👍"], me: "👍" });
    cb.send({ t: "react", id: m.id, emoji: "❤️" });
    expect((await ca.waitFor("react", (x) => x.reactions.top[0] === "❤️")).reactions.n).toBe(1);
    ca.send({ t: "react", id: m.id, emoji: "😂" });
    await cb.waitFor("react", (x) => x.reactions.n === 2);
    const again = await connect(b, room);
    const hello = again.msgs.find((x) => x.t === "hello") as Extract<ServerMsg, { t: "hello" }>;
    expect(hello.history.find((x) => x.id === m.id)!.reactions).toEqual({ n: 2, top: ["❤️", "😂"], me: "❤️" });
    const who = (await (await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages/${m.id}/reactions`, { headers: await headers(b) })).json()) as { people: Record<string, unknown>[] };
    expect(who.people.map((p) => [p.id, p.display_name, p.emoji])).toEqual([[b, "Bb", "❤️"], [a, "Aa", "😂"]]);
    expect(Object.keys(who.people[0]).sort()).toEqual(["avatar_url", "display_name", "emoji", "id", "username"]); // ไม่มีวันเกิด/อายุ
    cb.send({ t: "react", id: m.id, emoji: null });
    expect((await ca.waitFor("react", (x) => x.reactions.top[0] === "😂")).reactions).toEqual({ n: 1, top: ["😂"], me: "😂" });
    expect(await stubOf(room).unreadCount(room, a, 0)).toBe(0);
    await stubOf(room).flushNow();
    expect(await env.DB.prepare("SELECT last_message_at, last_preview, last_author FROM dm_threads WHERE id = ?").bind(room.slice(3)).first()).toEqual(before);
    // แก้ข้อความ: update ไม่มี reactions (หน้าคงยอดเดิม) · ประวัติยังมี
    await stubOf(room).editMessage(a, m.id, "hi2");
    expect((await cb.waitFor("update")).message.reactions).toBeUndefined();
    expect((await one(a, room, m.id)).reactions!.n).toBe(1);
  });

  it("ปฏิเสธ: ไม่ใช่อีโมจิ · ข้อความที่ลบ · การ์ดสาย · คนนอก · บล็อกใน DM (แต่เอาของตัวเองออกได้) · ลบข้อความ = อีโมจิหาย", async () => {
    const [a, b, x] = [await mkUser(), await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const m = await stubOf(room).sendMessage(room, a, { content: "hi" });
    const gone = await stubOf(room).sendMessage(room, a, { content: "ลบ" });
    await stubOf(room).react(room, b, gone.id, "👍");
    await stubOf(room).hideMessage(gone.id, a, false);
    const rows = () => runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec<{ message_id: string }>("SELECT message_id FROM reactions").toArray().map((r) => r.message_id));
    expect(await rows()).toEqual([]);
    await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("INSERT INTO messages (id, author_id, attachments, call, created_at) VALUES ('call-2', ?, '[]', '{\"status\":\"no_answer\",\"video\":false}', 1)", a));
    expect(await errOf(room, (r) => r.react(room, b, m.id, "hello"))).toBe("invalid_emoji");
    expect(await errOf(room, (r) => r.react(room, b, gone.id, "👍"))).toBe("message_deleted");
    expect(await errOf(room, (r) => r.react(room, b, "call-2", "👍"))).toBe("not_reactable");
    expect(await errOf(room, (r) => r.react(room, x, m.id, "👍"))).toBe("room_forbidden");
    expect(await errOf(room, (r) => r.reactionsOf(room, x, m.id))).toBe("room_forbidden");
    expect((await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages/${m.id}/reactions`, { headers: await headers(x) })).status).toBe(403);
    await stubOf(room).react(room, b, m.id, "👍");
    await blockUser(ctxOf(a), b);
    expect(await errOf(room, (r) => r.react(room, b, m.id, "😂"))).toBe("blocked");
    expect((await one(a, room, m.id)).reactions).toEqual({ n: 0, top: [] });
    await stubOf(room).react(room, b, m.id, null);
    expect(await rows()).toEqual([]);
  });

  it("กลุ่ม: คนที่บล็อกกันไม่เห็นอีโมจิของกัน (สด · ประวัติ · รายชื่อ) · คนที่สามเห็นครบ", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    await befriend(a, b, c);
    const room = `dm:${await createGroupDm(ctxOf(a), [b, c], "g")}`;
    const m = await stubOf(room).sendMessage(room, c, { content: "hi" });
    await blockUser(ctxOf(a), b);
    const [ca, cb, cc] = [await connect(a, room), await connect(b, room), await connect(c, room)];
    cb.send({ t: "react", id: m.id, emoji: "👍" });
    expect((await cc.waitFor("react")).reactions).toEqual({ n: 1, top: ["👍"] });
    expect((await ca.waitFor("react")).reactions).toEqual({ n: 0, top: [] });
    ca.send({ t: "react", id: m.id, emoji: "😮" });
    await cc.waitFor("react", (x) => x.reactions.n === 2);
    expect((await ca.waitFor("react", (x) => x.reactions.n === 1)).reactions).toEqual({ n: 1, top: ["😮"], me: "😮" });
    expect((await one(b, room, m.id)).reactions).toEqual({ n: 1, top: ["👍"], me: "👍" });
    expect((await stubOf(room).reactionsOf(room, b, m.id)).map((r) => r.user_id)).toEqual([b]);
    expect((await stubOf(room).reactionsOf(room, c, m.id)).map((r) => r.user_id)).toEqual([b, a]);
  });

  it("ห้องประกาศ/ถูกพัก = กดไม่ได้", async () => {
    const [o, u] = [await mkUser(), await mkUser()];
    const server = await S.createServer(ctxOf(o), { name: "React", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(u), server);
    const ch = (await S.listChannels(ctxOf(o), server))[0].id;
    const room = `channel:${ch}`;
    const m = await stubOf(room).sendMessage(room, o, { content: "hi" });
    await stubOf(room).react(room, u, m.id, "👍");
    await Mod.timeoutMember(ctxOf(o), server, u, 10, "x");
    expect(await errOf(room, (r) => r.react(room, u, m.id, "😂"))).toBe("timed_out");
    await Mod.timeoutMember(ctxOf(o), server, u, 0);
    await env.DB.prepare("UPDATE channels SET post_policy = 'admins' WHERE id = ?").bind(ch).run();
    expect(await errOf(room, (r) => r.react(room, u, m.id, "😂"))).toBe("announcements_only");
    await stubOf(room).react(room, u, m.id, null);
  });

  it("PDPA: ส่งออกอีโมจิของฉัน (ไม่มีเนื้อหาของคนอื่น) · ลบบัญชี = อีโมจิหาย · คนที่กดอย่างเดียวถูกจำห้องก่อนลบเซิร์ฟเวอร์", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const room = await dm(a, b);
    const m = await stubOf(room).sendMessage(room, a, { content: "เนื้อหาของเอ" });
    await stubOf(room).react(room, b, m.id, "🔥");
    const data = await exportMyData(ctxOf(b));
    expect(data.reactions).toEqual([{ room, room_name: "DM", items: [expect.objectContaining({ message_id: m.id, emoji: "🔥" })] }]);
    expect(JSON.stringify(data)).not.toContain("เนื้อหาของเอ");
    expect((await stubOf(room).authors()).sort()).toEqual([a, b].sort());
    await deleteMyAccount(ctxOf(b), "DELETE");
    expect(await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("SELECT * FROM reactions").toArray())).toEqual([]);
  });
});
