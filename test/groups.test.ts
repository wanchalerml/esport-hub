/** #esport-group-chat: กลุ่มสนทนา ≤ 10 · เพิ่ม/เอาออก/ออก/เปลี่ยนชื่อ · ผู้เยาว์กับคนแปลกหน้าห้าม · จำกัดต่อวัน */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { blockUser } from "../src/server/services/blocks";
import { listChats } from "../src/server/services/chats";
import * as D from "../src/server/services/dm";
import * as F from "../src/server/services/friends";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
async function befriend(a: string, b: string) {
  await F.sendFriendRequest(ctxOf(a), { user_id: b });
  await F.sendFriendRequest(ctxOf(b), { user_id: a });
}
const teen = () => mkUser({ birth: birthForAge(15), zone: "vn" });

describe("กลุ่มสนทนา", () => {
  it("สร้างจากเพื่อน → อยู่ในรายการแชท · ดูสมาชิก · เพิ่ม/เปลี่ยนชื่อ · คนสร้างเอาออกได้ · ออกเอง", async () => {
    const [a, b, c, d] = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    for (const x of [b, c, d]) await befriend(a, x);
    const g = await D.createGroupDm(ctxOf(a), [b, c], "ทีมคืนนี้");
    expect((await listChats(ctxOf(b))).find((r) => r.room === `dm:${g}`)).toMatchObject({ kind: "group", title: "ทีมคืนนี้" });
    const m = await D.groupMembers(ctxOf(b), g);
    expect(m.members.map((x) => x.id).sort()).toEqual([a, b, c].sort());
    expect(m.members.find((x) => x.id === a)?.is_creator).toBe(true);
    expect(await D.addGroupMembers(ctxOf(a), g, [d])).toBe(1);
    await D.renameGroupDm(ctxOf(c), g, "ทีมใหม่");
    await expect(D.removeGroupMember(ctxOf(b), g, c)).rejects.toEqual(code("group_creator_only"));
    await D.removeGroupMember(ctxOf(a), g, c);
    await expect(D.groupMembers(ctxOf(c), g)).rejects.toEqual(code("not_found"));
    await D.leaveGroupDm(ctxOf(d), g);
    expect((await D.groupMembers(ctxOf(a), g)).members.map((x) => x.id).sort()).toEqual([a, b].sort());
    // คนนอกกลุ่มดู/เพิ่มไม่ได้
    await expect(D.addGroupMembers(ctxOf(c), g, [c])).rejects.toEqual(code("not_found"));
  });

  it("เพิ่มได้เฉพาะคนที่ DM ถึงได้ · บล็อก/รอยินยอม/คนแปลกหน้า = ไม่ได้ · เกิน 10 คน = group_full", async () => {
    const a = await mkUser();
    const [b, c] = [await mkUser(), await mkUser()];
    await befriend(a, b);
    await befriend(a, c);
    const g = await D.createGroupDm(ctxOf(a), [b, c]);
    await expect(D.addGroupMembers(ctxOf(a), g, [await mkUser()])).rejects.toEqual(code("dm_not_allowed")); // คนแปลกหน้า
    const blocked = await mkUser();
    await befriend(a, blocked);
    await blockUser(ctxOf(blocked), a);
    await expect(D.addGroupMembers(ctxOf(a), g, [blocked])).rejects.toEqual(code("dm_not_allowed"));
    const pending = await mkUser({ birth: birthForAge(15), zone: "th" }); // รอผู้ปกครองยินยอม
    await expect(D.addGroupMembers(ctxOf(a), g, [pending])).rejects.toEqual(code("dm_not_allowed"));
    const more: string[] = [];
    for (let i = 0; i < 8; i++) {
      const x = await mkUser();
      await befriend(a, x);
      more.push(x);
    }
    await expect(D.addGroupMembers(ctxOf(a), g, more)).rejects.toEqual(code("group_full")); // 3 + 8 = 11
    expect(await D.addGroupMembers(ctxOf(a), g, more.slice(0, 7))).toBe(7); // = 10
  });

  it("ผู้เยาว์: เพิ่มผู้เยาว์เข้ากลุ่มที่มีคนแปลกหน้าของเขาไม่ได้ · เพิ่มคนแปลกหน้าเข้ากลุ่มที่มีผู้เยาว์ไม่ได้ · ทุกคนรู้จักกัน = ได้", async () => {
    const a = await mkUser();
    const b = await mkUser();
    const kid = await teen();
    await befriend(a, b);
    await F.sendFriendRequest(ctxOf(a), { token: (await F.myFriendLink(ctxOf(kid))).token });
    await F.sendFriendRequest(ctxOf(kid), { user_id: a });
    // kid เป็นเพื่อน a แต่ไม่รู้จัก b
    await expect(D.createGroupDm(ctxOf(a), [b, kid])).rejects.toEqual(code("group_minor_protected"));
    const c = await mkUser();
    await befriend(a, c);
    const g = await D.createGroupDm(ctxOf(a), [b, c]);
    await expect(D.addGroupMembers(ctxOf(a), g, [kid])).rejects.toEqual(code("group_minor_protected"));
    // ทุกคนเป็นเพื่อน kid → ได้
    for (const x of [b, c]) {
      await F.sendFriendRequest(ctxOf(x), { token: (await F.myFriendLink(ctxOf(kid))).token });
      await F.sendFriendRequest(ctxOf(kid), { user_id: x });
    }
    expect(await D.addGroupMembers(ctxOf(a), g, [kid])).toBe(1);
    // มีผู้เยาว์แล้ว → เพิ่มคนที่ผู้เยาว์ไม่รู้จักไม่ได้
    const d = await mkUser();
    await befriend(a, d);
    await expect(D.addGroupMembers(ctxOf(a), g, [d])).rejects.toEqual(code("group_minor_protected"));
  });

  it("จำกัดสร้างกลุ่มต่อวัน: บัญชีใหม่ 2 · ปกติ 10", async () => {
    const fresh = await mkUser({ fresh: true });
    const fs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const x = await mkUser();
      await befriend(fresh, x);
      fs.push(x);
    }
    await D.createGroupDm(ctxOf(fresh), fs);
    await D.createGroupDm(ctxOf(fresh), fs);
    await expect(D.createGroupDm(ctxOf(fresh), fs)).rejects.toEqual(code("daily_limit"));
    void env;
  });
});
