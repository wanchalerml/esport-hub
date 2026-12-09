/** #chat-pin: ปักหมุดแชท/กลุ่ม/ห้องเซิร์ฟเวอร์ · สูงสุด 5 · เฉพาะห้องที่เป็นสมาชิก · ออกกลุ่ม/ออกเซิร์ฟเวอร์/ลบเพื่อน = หมุดหาย */
import { describe, expect, it } from "vitest";
import { listChats, MAX_PINS, setPin } from "../src/server/services/chats";
import * as D from "../src/server/services/dm";
import * as F from "../src/server/services/friends";
import * as S from "../src/server/services/servers";
import { ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
async function befriend(a: string, b: string) {
  await F.sendFriendRequest(ctxOf(a), { user_id: b });
  await F.sendFriendRequest(ctxOf(b), { user_id: a });
}
const ctxAt = (uid: string, t: number) => ({ ...ctxOf(uid), now: () => t });

describe("ปักหมุดแชท", () => {
  it("ปักแล้วอยู่บนสุด เรียงปักล่าสุดก่อน · เลิกปักกลับไปเรียงตามข้อความ", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    await befriend(a, b);
    await befriend(a, c);
    const ab = `dm:${await D.startDm(ctxOf(a), b)}`;
    const ac = `dm:${await D.startDm(ctxOf(a), c)}`;
    await setPin(ctxAt(a, 1000), ab, true);
    await setPin(ctxAt(a, 2000), ac, true);
    let rows = await listChats(ctxOf(a));
    expect(rows.slice(0, 2).map((r) => r.room)).toEqual([ac, ab]);
    expect(rows[0].pinned_at).toBe(2000);
    await setPin(ctxOf(a), ac, false);
    rows = await listChats(ctxOf(a));
    expect(rows[0].room).toBe(ab);
    expect(rows.find((r) => r.room === ac)?.pinned_at).toBeNull();
    // หมุดเป็นของบัญชี a เท่านั้น
    expect((await listChats(ctxOf(b))).find((r) => r.room === ab)?.pinned_at).toBeNull();
  });

  it(`เพดาน ${MAX_PINS} รวมแชท+กลุ่ม+ห้องเซิร์ฟเวอร์ · เกิน = pin_limit ไม่เด้งตัวเก่า · ปักซ้ำไม่นับเพิ่ม`, async () => {
    const a = await mkUser();
    const friends = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    for (const f of friends) await befriend(a, f);
    const rooms = [];
    for (const f of friends) rooms.push(`dm:${await D.startDm(ctxOf(a), f)}`);
    rooms.push(`dm:${await D.createGroupDm(ctxOf(a), friends.slice(0, 2), "G")}`);
    const srv = await S.createServer(ctxOf(a), { name: "Pin Srv", country_zone: "th", is_discoverable: false });
    const ch = `channel:${(await S.listChannels(ctxOf(a), srv))[0].id}`;
    for (const r of rooms) await setPin(ctxOf(a), r, true);
    await setPin(ctxOf(a), rooms[0], true); // ซ้ำ = ไม่ error
    await expect(setPin(ctxOf(a), ch, true)).rejects.toEqual(code("pin_limit"));
    const pinned = (await listChats(ctxOf(a))).filter((r) => r.pinned_at !== null).map((r) => r.room);
    expect(pinned.sort()).toEqual([...rooms].sort());
    await setPin(ctxOf(a), rooms[4], false);
    await setPin(ctxOf(a), ch, true);
    expect((await listChats(ctxOf(a)))[0]).toMatchObject({ room: ch, kind: "channel" });
  });

  it("ปักได้เฉพาะห้องที่เป็นสมาชิก · ห้องรูปแบบแปลก = invalid_room", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    await befriend(b, c);
    const bc = `dm:${await D.startDm(ctxOf(b), c)}`;
    await expect(setPin(ctxOf(a), bc, true)).rejects.toBeTruthy();
    const srv = await S.createServer(ctxOf(b), { name: "Private", country_zone: "th", is_discoverable: false });
    const ch = `channel:${(await S.listChannels(ctxOf(b), srv))[0].id}`;
    await expect(setPin(ctxOf(a), ch, true)).rejects.toBeTruthy();
    await expect(setPin(ctxOf(a), "support", true)).rejects.toEqual(code("invalid_room"));
    expect((await listChats(ctxOf(a))).some((r) => r.pinned_at !== null)).toBe(false);
  });

  it("ออกกลุ่ม / ถูกเอาออก / ออกเซิร์ฟเวอร์ / ลบเพื่อน = หมุดหายเอง (ไม่กินโควตา)", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    await befriend(a, b);
    await befriend(a, c);
    await befriend(b, c);
    const g1 = await D.createGroupDm(ctxOf(a), [b, c], "G1");
    const g2 = await D.createGroupDm(ctxOf(a), [b, c], "G2");
    const ab = `dm:${await D.startDm(ctxOf(b), a)}`;
    const srv = await S.createServer(ctxOf(a), { name: "Leave Srv", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(b), srv);
    const ch = `channel:${(await S.listChannels(ctxOf(a), srv))[0].id}`;
    for (const r of [`dm:${g1}`, `dm:${g2}`, ab, ch]) await setPin(ctxOf(b), r, true);
    await setPin(ctxOf(a), ab, true);
    await D.leaveGroupDm(ctxOf(b), g1);
    await D.removeGroupMember(ctxOf(a), g2, b);
    await S.leaveServer(ctxOf(b), srv);
    await F.unfriend(ctxOf(b), a);
    expect((await listChats(ctxOf(b))).filter((r) => r.pinned_at !== null)).toEqual([]);
    expect((await listChats(ctxOf(a))).find((r) => r.room === ab)?.pinned_at).toBeNull(); // ลบเพื่อน = หายทั้งสองฝั่ง
    // โควตากลับมาเต็ม 5
    const more = [await mkUser(), await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    for (const m of more) {
      await befriend(b, m);
      await setPin(ctxOf(b), `dm:${await D.startDm(ctxOf(b), m)}`, true);
    }
  });

  it("PUT /api/chats/pins ผ่าน router (CSRF) · เกิน 5 = 422 pin_limit", async () => {
    const { SELF } = await import("cloudflare:test");
    const { createSession } = await import("../src/server/auth/session");
    const a = await mkUser();
    const s = await createSession(ctxOf(a), a);
    const rooms: string[] = [];
    for (let i = 0; i < 6; i++) {
      const f = await mkUser();
      await befriend(a, f);
      rooms.push(`dm:${await D.startDm(ctxOf(a), f)}`);
    }
    const put = (room: string, pinned: boolean) =>
      SELF.fetch("https://example.com/api/chats/pins", {
        method: "PUT",
        headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ room, pinned }),
      });
    for (const r of rooms.slice(0, 5)) expect((await put(r, true)).status).toBe(200);
    const over = await put(rooms[5], true);
    expect(over.status).toBe(422);
    expect(await over.json()).toMatchObject({ error: "pin_limit" });
    expect(await (await put(rooms[0], false)).json()).toMatchObject({ pinned: false, count: 4 });
  });
});
