/** #esport-friends: เพื่อน/คำขอ/ลิงก์ QR · ความปลอดภัยผู้เยาว์ · กันสแปม · รายการแชท */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { canDm } from "../src/server/authz";
import { makeCtx } from "../src/server/ctx";
import { blockUser } from "../src/server/services/blocks";
import { listChats } from "../src/server/services/chats";
import * as F from "../src/server/services/friends";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const uname = async (id: string) => (await env.DB.prepare("SELECT username FROM profiles WHERE id = ?").bind(id).first<{ username: string }>())!.username;
const teen = () => mkUser({ birth: birthForAge(15), zone: "vn" });

describe("เพื่อน: ผู้ใหญ่ ↔ ผู้ใหญ่", () => {
  it("ค้น @username → ส่งคำขอ → รับ = เพื่อน + เปิดแชท DM ทันที → DM/โทรได้", async () => {
    const a = await mkUser();
    const b = await mkUser();
    expect(await canDm(env.DB, a, b, Date.now())).toBe(false); // ยังไม่รู้จักกัน
    const found = await F.searchPeople(ctxOf(a), `@${await uname(b)}`);
    expect(found.map((x) => x.id)).toContain(b);
    const r = await F.sendFriendRequest(ctxOf(a), { user_id: b });
    expect(r.status).toBe("pending");
    expect((await F.listFriendRequests(ctxOf(b))).incoming.map((x) => x.request_id)).toContain(r.requestId);
    const thread = await F.acceptFriendRequest(ctxOf(b), r.requestId!);
    expect(thread).toMatch(/^[0-9a-f-]{36}$/);
    expect(await canDm(env.DB, a, b, Date.now())).toBe(true);
    expect((await F.listFriends(ctxOf(a))).map((x) => x.id)).toEqual([b]);
    // เลิกเพื่อน → DM ใหม่ไม่ได้อีก (ไม่มีเซิร์ฟเวอร์ร่วม)
    await F.unfriend(ctxOf(a), b);
    expect(await canDm(env.DB, a, b, Date.now())).toBe(false);
  });

  it("อีกฝ่ายขอมาก่อน → ส่งกลับ = เป็นเพื่อนทันที · ยกเลิก/ปฏิเสธได้ · ปฏิเสธแล้วส่งซ้ำได้หลัง 30 วัน", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await F.sendFriendRequest(ctxOf(a), { user_id: b });
    expect((await F.sendFriendRequest(ctxOf(b), { user_id: a })).status).toBe("friends");
    const c = await mkUser();
    const r1 = await F.sendFriendRequest(ctxOf(a), { user_id: c });
    await F.cancelFriendRequest(ctxOf(a), r1.requestId!);
    const r2 = await F.sendFriendRequest(ctxOf(a), { user_id: c });
    await expect(F.cancelFriendRequest(ctxOf(c), r2.requestId!)).rejects.toEqual(code("request_not_found")); // ยกเลิกได้เฉพาะคนส่ง
    await F.declineFriendRequest(ctxOf(c), r2.requestId!);
    await expect(F.sendFriendRequest(ctxOf(a), { user_id: c })).rejects.toEqual(code("friend_recently_declined"));
    const later = makeCtx(env, a);
    later.now = () => Date.now() + 31 * 24 * 3600_000;
    expect((await F.sendFriendRequest(later, { user_id: c })).status).toBe("pending");
  });
});

describe("เพื่อน: ความปลอดภัยผู้เยาว์ (teen-by-default)", () => {
  it("ผู้ใหญ่ → ผู้เยาว์คนแปลกหน้า = ปฏิเสธ · ผู้เยาว์ไม่ปรากฏในการค้น", async () => {
    const adult = await mkUser();
    const kid = await teen();
    expect((await F.searchPeople(ctxOf(adult), await uname(kid))).map((x) => x.id)).not.toContain(kid);
    await expect(F.sendFriendRequest(ctxOf(adult), { user_id: kid })).rejects.toEqual(code("friend_minor_protected"));
    // ผู้เยาว์ → ผู้ใหญ่คนแปลกหน้า ก็ไม่ได้ (ค้นเห็นเฉพาะคนในเซิร์ฟเวอร์เดียวกัน)
    expect(await F.searchPeople(ctxOf(kid), await uname(adult))).toEqual([]);
    await expect(F.sendFriendRequest(ctxOf(kid), { user_id: adult })).rejects.toEqual(code("friend_minor_protected"));
  });

  it("ผ่านลิงก์/QR ที่ผู้เยาว์แชร์เอง = ได้ · หมุนลิงก์ใหม่/ปิดลิงก์ = ลิงก์เดิมใช้ไม่ได้", async () => {
    const adult = await mkUser();
    const kid = await teen();
    const link = await F.myFriendLink(ctxOf(kid));
    const info = await F.friendLinkInfo(ctxOf(adult), link.token);
    expect(info?.relation).toBe("can_request");
    const r = await F.sendFriendRequest(ctxOf(adult), { token: link.token });
    expect(r.status).toBe("pending");
    await F.acceptFriendRequest(ctxOf(kid), r.requestId!);
    expect(await canDm(env.DB, adult, kid, Date.now())).toBe(true);
    const rot = await F.rotateFriendLink(ctxOf(kid));
    expect(rot.token).not.toBe(link.token);
    await expect(F.sendFriendRequest(ctxOf(await mkUser()), { token: link.token })).rejects.toEqual(code("friend_link_invalid"));
    await F.setFriendLinkEnabled(ctxOf(kid), false);
    expect(await F.friendLinkInfo(ctxOf(adult), rot.token)).toBeNull();
  });

  it("อยู่เซิร์ฟเวอร์เดียวกัน = ผู้ใหญ่ส่งคำขอถึงผู้เยาว์ได้ · ผู้เยาว์ค้นเจอเพื่อนร่วมเซิร์ฟเวอร์", async () => {
    const adult = await mkUser();
    const kid = await teen();
    const srv = await S.createServer(ctxOf(adult), { name: "Same", country_zone: "th" });
    await S.joinDiscoverableServer(ctxOf(kid), srv).catch(async () => {
      const inv = await S.createInvite(ctxOf(adult), srv);
      await S.joinServer(ctxOf(kid), inv);
    });
    expect((await F.searchPeople(ctxOf(kid), await uname(adult))).map((x) => x.id)).toContain(adult);
    expect((await F.sendFriendRequest(ctxOf(adult), { user_id: kid })).status).toBe("pending");
  });

  it("ไทยรอผู้ปกครองยินยอม = เพิ่มเพื่อนไม่ได้ (ส่ง/ค้น/ลิงก์)", async () => {
    const pending = await mkUser({ birth: birthForAge(15), zone: "th" });
    const adult = await mkUser();
    await expect(F.sendFriendRequest(ctxOf(pending), { user_id: adult })).rejects.toEqual(code("parental_consent_required"));
    await expect(F.myFriendLink(ctxOf(pending))).rejects.toEqual(code("parental_consent_required"));
    await expect(F.sendFriendRequest(ctxOf(adult), { user_id: pending })).rejects.toEqual(code("user_not_found"));
  });
});

describe("เพื่อน: บล็อก / ตั้งค่า / กันสแปม", () => {
  it("บล็อก = เลิกเพื่อน + ยกเลิกคำขอ + ส่งคำขอไม่ได้ + ค้นไม่เจอ", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await F.sendFriendRequest(ctxOf(a), { user_id: b });
    await F.sendFriendRequest(ctxOf(b), { user_id: a });
    await blockUser(ctxOf(b), a);
    expect(await F.listFriends(ctxOf(a))).toEqual([]);
    await expect(F.sendFriendRequest(ctxOf(a), { user_id: b })).rejects.toEqual(code("friend_not_allowed"));
    expect(await F.searchPeople(ctxOf(a), await uname(b))).toEqual([]);
    expect(await canDm(env.DB, a, b, Date.now())).toBe(false);
  });

  it("ใครส่งคำขอได้: ไม่มีใคร = ปิดทุกทาง · เซิร์ฟเวอร์เดียวกัน = ค้นไม่เจอแต่ลิงก์ได้", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await F.setFriendPolicy(ctxOf(b), "same_server");
    expect(await F.searchPeople(ctxOf(a), await uname(b))).toEqual([]);
    await expect(F.sendFriendRequest(ctxOf(a), { user_id: b })).rejects.toEqual(code("friend_requests_closed"));
    expect((await F.sendFriendRequest(ctxOf(a), { token: (await F.myFriendLink(ctxOf(b))).token })).status).toBe("pending");
    const c = await mkUser();
    await F.setFriendPolicy(ctxOf(c), "nobody");
    await expect(F.sendFriendRequest(ctxOf(a), { token: (await F.myFriendLink(ctxOf(c))).token })).rejects.toEqual(code("friend_requests_closed"));
    await expect(F.setFriendPolicy(ctxOf(c), "friends_of_friends")).rejects.toEqual(code("invalid_policy"));
  });

  it("โควตาคำขอต่อวัน: บัญชีใหม่ 5 · ปกติ 20", async () => {
    const fresh = await mkUser({ fresh: true });
    for (let i = 0; i < 5; i++) await F.sendFriendRequest(ctxOf(fresh), { user_id: await mkUser() });
    await expect(F.sendFriendRequest(ctxOf(fresh), { user_id: await mkUser() })).rejects.toEqual(code("daily_limit"));
    const normal = await mkUser();
    for (let i = 0; i < 20; i++) await F.sendFriendRequest(ctxOf(normal), { user_id: await mkUser() });
    await expect(F.sendFriendRequest(ctxOf(normal), { user_id: await mkUser() })).rejects.toEqual(code("daily_limit"));
  });
});

describe("รายการแชทแบบ WhatsApp", () => {
  it("DM ของเพื่อน + ห้องแรกของเซิร์ฟเวอร์ · ข้อความล่าสุด/ยังไม่อ่าน · ลบข้อความล่าสุด = ตัวอย่างหายจาก D1", async () => {
    const a = await mkUser({ name: "Alice" });
    const b = await mkUser({ name: "Bob" });
    await F.sendFriendRequest(ctxOf(a), { user_id: b });
    const thread = (await F.sendFriendRequest(ctxOf(b), { user_id: a })).threadId!;
    const room = `dm:${thread}`;
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    const m = await stub.sendMessage(room, b, { content: "สวัสดีเพื่อนใหม่" });
    await stub.flushNow();
    const srv = await S.createServer(ctxOf(a), { name: "My Srv", country_zone: "th" });
    const chats = await listChats(ctxOf(a));
    const dm = chats.find((c) => c.room === room)!;
    expect(dm).toMatchObject({ kind: "dm", preview: "สวัสดีเพื่อนใหม่", unread: true });
    expect(dm.title).toContain("Bob");
    expect(chats.some((c) => c.kind === "channel" && c.title === "My Srv")).toBe(true);
    expect(chats[0].room === room || chats[0].title === "My Srv").toBe(true);
    void srv;
    await stub.hideMessage(m.id, b, false);
    expect((await listChats(ctxOf(a))).find((c) => c.room === room)!.preview).toBeNull();
  });
});
