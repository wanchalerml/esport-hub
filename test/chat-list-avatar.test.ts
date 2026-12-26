/** #chat-list-avatar (Kelvin 26 ธ.ค. 21:50): หน้ารายการแชทไม่แสดงรูปโปรไฟล์ → แชท 1:1 ส่งรูปอีกฝ่าย (avatarSql · avatar_mode) · บล็อก/กลุ่ม/ห้องเซิร์ฟเวอร์ = null */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { blockUser, unblockUser } from "../src/server/services/blocks";
import { listChats } from "../src/server/services/chats";
import * as D from "../src/server/services/dm";
import * as F from "../src/server/services/friends";
import * as PS from "../src/server/services/profile-settings";
import * as S from "../src/server/services/servers";
import { ctxOf, mkUser } from "./helpers";

async function befriend(a: string, b: string) {
  await F.sendFriendRequest(ctxOf(a), { user_id: b });
  await F.sendFriendRequest(ctxOf(b), { user_id: a });
}
const G = "https://lh3.googleusercontent.com/chat-list-avatar";

describe("#chat-list-avatar", () => {
  it("แชท 1:1 = รูปของอีกฝ่ายตาม avatar_mode · ตัวอักษร = null · บล็อกฝั่งไหนก็ได้ = null · กลุ่ม/ห้องเซิร์ฟเวอร์ = null", async () => {
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    await befriend(a, b);
    await befriend(a, c);
    await befriend(b, c);
    await env.DB.prepare("UPDATE profiles SET avatar_url = ? WHERE id IN (?, ?)").bind(G, a, b).run();
    const ab = `dm:${await D.startDm(ctxOf(a), b)}`;
    const group = `dm:${await D.createGroupDm(ctxOf(a), [b, c], "G")}`;
    const srv = await S.createServer(ctxOf(a), { name: "Srv", country_zone: "th", is_discoverable: true });
    await PS.setAvatarMode(ctxOf(b), "google");
    await PS.setAvatarMode(ctxOf(a), "google");
    const row = async (uid: string, room: string) => (await listChats(ctxOf(uid))).find((r) => r.room === room)!;

    expect((await row(a, ab)).avatar_url).toBe(G); // a เห็นรูป b
    expect((await row(b, ab)).avatar_url).toBe(G); // b เห็นรูป a (ไม่ใช่รูปตัวเอง)
    await PS.setAvatarMode(ctxOf(a), "letter");
    expect((await row(b, ab)).avatar_url).toBeNull(); // a เลือกตัวอักษร = ไม่ส่งรูป Google ดิบ
    expect((await row(a, ab)).avatar_url).toBe(G);

    expect((await row(a, group)).avatar_url).toBeNull();
    const chans = (await listChats(ctxOf(a))).filter((r) => r.kind === "channel");
    expect(chans.length).toBeGreaterThan(0);
    expect(chans.every((r) => r.avatar_url === null)).toBe(true);
    expect(srv).toBeTruthy();

    // บล็อก: ห้อง 1:1 ยังอยู่ในรายการ แต่ทั้งคนบล็อกและคนถูกบล็อกไม่เห็นรูป
    await blockUser(ctxOf(b), a);
    for (const [u, other] of [[a, b], [b, a]] as const) {
      const r = (await listChats(ctxOf(u))).find((x) => x.room === ab);
      expect(r, "ห้องยังอยู่ในรายการ").toBeDefined();
      expect(r!.avatar_url, `${u === a ? "ผู้ถูกบล็อก" : "ผู้บล็อก"} ไม่เห็นรูป ${other === a ? "a" : "b"}`).toBeNull();
    }
    await unblockUser(ctxOf(b), a);
    expect((await row(a, ab)).avatar_url).toBe(G); // เลิกบล็อก = เห็นรูปอีกครั้ง
  });
});
