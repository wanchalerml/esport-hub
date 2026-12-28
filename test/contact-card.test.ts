/** #contact-card (issue #206 PR B): แชร์/ส่งต่อคอนแทค — กติกาที่ server · ไม่มีวันเกิดในคำตอบ · การ์ดไม่ใช่ทางลัดข้ามกติกาเพื่อน */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import { exportMyData } from "../src/server/services/privacy";
import { CONTACT_POLICY } from "../src/server/services/contacts";
import type { Message } from "../src/realtime/protocol";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}
const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
async function dm(a: string, b: string) {
  await befriend(a, b);
  return `dm:${await startDm(ctxOf(a), b)}`;
}
const setBirth = (id: string, birth: string | null) => env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(birth, id).run();
const setShare = (id: string, on: boolean) => env.DB.prepare("UPDATE profiles SET contact_share = ? WHERE id = ?").bind(on ? 1 : 0, id).run();

type Res = { results: ({ room: string; ok: true; id: string } | { room: string; ok: false; error: string })[]; error?: string };
async function share(uid: string, contact: string, rooms: string[]) {
  const r = await SELF.fetch(`${ORIGIN}/api/contacts/share`, {
    method: "POST",
    headers: await headers(uid),
    body: JSON.stringify({ contact_id: contact, to: rooms.map((room) => ({ room, nonce: crypto.randomUUID() })) }),
  });
  return { status: r.status, body: (await r.json()) as Res };
}
async function card(uid: string, room: string, id: string) {
  const r = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages/${id}/contact`, { headers: await headers(uid) });
  return { status: r.status, text: await r.text() };
}
async function forward(uid: string, from: string, id: string, room: string) {
  const r = await SELF.fetch(`${ORIGIN}/api/forward`, { method: "POST", headers: await headers(uid), body: JSON.stringify({ from, id, to: [{ room, nonce: crypto.randomUUID() }] }) });
  return (await r.json()) as Res;
}
const okId = (r: Res) => {
  const x = r.results[0];
  if (!x.ok) throw new Error(`not ok: ${x.error}`);
  return x.id;
};
async function msg(uid: string, room: string, id: string): Promise<Message> {
  return (await stubOf(room).historyFor(room, uid, null, true)).find((m) => m.id === id)!;
}

describe("#contact-card", () => {
  it("แชร์การ์ดตัวเอง → ข้อความเก็บแค่ user id + ข้อความสำรอง · การ์ดดึงสด (ไม่มีวันเกิด) · ส่งออกข้อมูลมีช่อง contact", async () => {
    const a = await mkUser({ name: "Alice" });
    const c = await mkUser();
    const room = await dm(a, c);
    const r = await share(a, a, [room]);
    expect(r.status).toBe(200);
    const id = okId(r.body);
    const m = await msg(c, room, id);
    expect(m.contact).toEqual({ id: a });
    expect(m.content).toBe("👤 คอนแทค"); // หน้าเก่า/รายการแชท/push ไม่เป็นฟองว่าง
    const got = await card(c, room, id);
    expect(got.status).toBe(200);
    expect(got.text).not.toMatch(/birth|email|phone/);
    expect(JSON.parse(got.text)).toMatchObject({ state: "ok", user: { id: a, display_name: "Alice" }, relation: "friends" });
    const mine = await card(a, room, id);
    expect(JSON.parse(mine.text).relation).toBe("self");
    const ex = (await exportMyData(ctxOf(a))) as unknown as { messages: { items: { contact: string | null }[] }[] };
    expect(ex.messages.flatMap((r) => r.items).some((x) => x.contact === a)).toBe(true);
    // การ์ดแก้ไม่ได้ (ลบได้)
    let edit = "";
    try {
      await stubOf(room).editMessage(a, id, "แก้");
    } catch (e) {
      edit = (e as Error).message;
    }
    expect(edit).toBe("forbidden");
  });

  it("เพื่อนผู้ใหญ่ / ยังไม่ใส่วันเกิด = เพื่อนแชร์ได้ · ใส่วันเกิดแล้ว < 18 = ถูกปฏิเสธที่ server · ไม่ใช่เพื่อน = แชร์ไม่ได้", async () => {
    expect(CONTACT_POLICY.unknownAgeShareable).toBe(true);
    const me = await mkUser();
    const c = await mkUser();
    const adult = await mkUser();
    const unknown = await mkUser();
    const teen = await mkUser();
    const stranger = await mkUser();
    await setBirth(unknown, null);
    await setBirth(teen, birthForAge(15));
    for (const f of [adult, unknown, teen]) await befriend(me, f);
    const room = await dm(me, c);
    expect((await share(me, adult, [room])).body.results[0].ok).toBe(true);
    expect((await share(me, unknown, [room])).body.results[0].ok).toBe(true);
    const t = await share(me, teen, [room]);
    expect(t.status).toBe(403);
    expect(t.body.error).toBe("contact_not_shareable");
    expect((await share(me, stranger, [room])).status).toBe(403);
    // รายชื่อในแผ่นเลือก: ตัวเองแรกสุด · teen = shareable false · ไม่มีวันเกิด/อายุในคำตอบ
    const r = await SELF.fetch(`${ORIGIN}/api/contacts/shareable`, { headers: await headers(me) });
    const text = await r.text();
    expect(text).not.toMatch(/birth|age_group/);
    const list = (JSON.parse(text) as { contacts: { id: string; self: boolean; shareable: boolean }[] }).contacts;
    expect(list[0]).toMatchObject({ id: me, self: true, shareable: true });
    const flag = (id: string) => list.find((x) => x.id === id)?.shareable;
    expect([flag(adult), flag(unknown), flag(teen)]).toEqual([true, true, false]);
    expect(list.some((x) => x.id === stranger)).toBe(false);
  });

  it("ผู้เยาว์แชร์การ์ดตัวเองได้ · คนอื่นส่งต่อการ์ดนั้นไม่ได้ · เพิ่มเพื่อนผ่านการ์ด = กติกาเดิม (ไม่ใช่ทางลัด)", async () => {
    const teen = await mkUser();
    await setBirth(teen, birthForAge(15));
    const friend = await mkUser();
    const other = await mkUser();
    const room = await dm(teen, friend);
    const id = okId((await share(teen, teen, [room])).body);
    const room2 = await dm(friend, other);
    const f = await forward(friend, room, id, room2);
    expect(f.results[0]).toEqual({ room: room2, ok: false, error: "contact_not_shareable" });
    // การ์ดไม่ใช่ทางลัด: เจ้าของปิดรับคำขอเพื่อน → กดเพิ่มเพื่อนจากการ์ด = friend_requests_closed (กติกาเดิม)
    const closed = await mkUser();
    await env.DB.prepare("UPDATE profiles SET friend_requests_from = 'nobody' WHERE id = ?").bind(closed).run();
    const room3 = await dm(closed, friend);
    const cid = okId((await share(closed, closed, [room3])).body);
    const g = await SELF.fetch(`${ORIGIN}/api/dms/group`, { method: "POST", headers: await headers(friend), body: JSON.stringify({ user_ids: [closed, other] }) });
    expect(g.status).toBe(201);
    const gid = `dm:${((await g.json()) as { id: string }).id}`;
    const f2 = okId(await forward(friend, room3, cid, gid));
    const add = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(gid)}/messages/${f2}/contact/add`, { method: "POST", headers: await headers(other) });
    expect(add.status).toBe(403);
    expect(((await add.json()) as { error: string }).error).toBe("friend_requests_closed");
  });

  it("ส่งต่อการ์ดผู้ใหญ่ = ตรวจซ้ำในนามผู้ส่งต่อ (ต้องเป็นเพื่อนเจ้าของการ์ด) · ป้ายส่งต่อ + contact เดิม", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const room = await dm(owner, me);
    const id = okId((await share(owner, owner, [room])).body);
    const room2 = await dm(me, c);
    const f = await forward(me, room, id, room2);
    const fid = okId(f);
    const m = await msg(c, room2, fid);
    expect(m.forwarded).toBe(true);
    expect(m.contact).toEqual({ id: owner });
    // c ไม่ใช่เพื่อน owner → ส่งต่อต่อไม่ได้
    const d = await mkUser();
    const room3 = await dm(c, d);
    expect((await forward(c, room2, fid, room3)).results[0]).toMatchObject({ ok: false, error: "contact_not_shareable" });
  });

  it("ปิด 'ให้เพื่อนแชร์คอนแทคของฉัน' → เพื่อนแชร์ไม่ได้ (รหัสเดียวกับผู้เยาว์) · การ์ดเก่าที่เพื่อนส่งไว้ = ไม่พบผู้ใช้ · การ์ดที่ส่งเองยังเห็น", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    await befriend(owner, me);
    const room = await dm(me, c);
    const byFriend = okId((await share(me, owner, [room])).body);
    const room2 = await dm(owner, c);
    const bySelf = okId((await share(owner, owner, [room2])).body);
    const r = await SELF.fetch(`${ORIGIN}/api/me/privacy`, { method: "PUT", headers: await headers(owner), body: JSON.stringify({ contact_share: false }) });
    expect(((await r.json()) as { contact_share: boolean }).contact_share).toBe(false);
    const again = await share(me, owner, [room]);
    expect(again.body.error).toBe("contact_not_shareable");
    expect(JSON.parse((await card(c, room, byFriend)).text)).toEqual({ state: "gone" });
    expect(JSON.parse((await card(c, room2, bySelf)).text).state).toBe("ok");
    await setShare(owner, true);
    expect(JSON.parse((await card(c, room, byFriend)).text).state).toBe("ok");
  });

  it("บล็อกกัน = การ์ดขึ้นไม่พบผู้ใช้ · เพิ่มเพื่อนจากการ์ดไม่ได้ · ใส่วันเกิดทีหลัง < 18 = การ์ดเก่าที่คนอื่นส่งใช้ไม่ได้", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    await befriend(owner, me);
    const room = await dm(me, c);
    const id = okId((await share(me, owner, [room])).body);
    expect(JSON.parse((await card(c, room, id)).text)).toMatchObject({ state: "ok", relation: "can_request" });
    await blockUser(ctxOf(owner), c);
    expect(JSON.parse((await card(c, room, id)).text)).toEqual({ state: "gone" });
    const add = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages/${id}/contact/add`, { method: "POST", headers: await headers(c) });
    expect(add.status).toBe(404);
    // อีกคน: ใส่วันเกิดทีหลังเป็น < 18
    const late = await mkUser();
    await befriend(late, me);
    await setBirth(late, null);
    const id2 = okId((await share(me, late, [room])).body);
    await setBirth(late, birthForAge(16));
    expect(JSON.parse((await card(c, room, id2)).text)).toEqual({ state: "gone" });
  });

  it("เพิ่มเพื่อนจากการ์ดผู้ใหญ่ = คำขอเป็นเพื่อนปกติ (รอเจ้าของรับ) · id ข้อความที่ไม่ใช่การ์ด/ห้องที่อ่านไม่ได้ = ไม่ได้ข้อมูล", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    await befriend(owner, me);
    const room = await dm(me, c);
    const id = okId((await share(me, owner, [room])).body);
    const add = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages/${id}/contact/add`, { method: "POST", headers: await headers(c) });
    expect(((await add.json()) as { status: string }).status).toBe("pending");
    expect(JSON.parse((await card(c, room, id)).text).relation).toBe("pending_out");
    const plain = await stubOf(room).sendMessage(room, me, { content: "สวัสดี" });
    expect(JSON.parse((await card(c, room, plain.id)).text)).toEqual({ state: "gone" });
    const outsider = await mkUser();
    expect((await card(outsider, room, id)).status).toBe(403);
    // ส่งผ่าน HTTP/WebSocket ปกติใส่ contact เองไม่ได้ (ช่องนี้ไม่มีใน input)
    const fake = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, {
      method: "POST",
      headers: await headers(me),
      body: JSON.stringify({ content: "x", contact: { id: owner }, nonce: crypto.randomUUID() }),
    });
    const fm = (await fake.json()) as Message;
    expect(fm.contact).toBeUndefined();
  });

  it("migration 0056: contact_share ค่าเริ่ม = เปิด", async () => {
    const u = await mkUser();
    const r = await env.DB.prepare("SELECT contact_share FROM profiles WHERE id = ?").bind(u).first<{ contact_share: number }>();
    expect(r!.contact_share).toBe(1);
  });
});
