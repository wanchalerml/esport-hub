/** #arena-age-jit-ก (Kelvin 8 ธ.ค. 22:4x): ถามวันเกิดตอนจะใช้ครั้งแรก → กฎตามอายุจริง */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { startDm } from "../src/server/services/dm";
import { searchPeople, sendFriendRequest } from "../src/server/services/friends";
import { getMyProfile, setBirthDate, updateMyProfile } from "../src/server/services/profiles";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
async function unknownUser(zone = "vn") {
  const u = await mkUser({ zone });
  await env.DB.prepare("UPDATE profiles SET birth_date = NULL, age_group = 'unknown', allow_stranger_dm = 0 WHERE id = ?").bind(u).run();
  return u;
}

describe("#arena-age-jit-ก ถามวันเกิดตอนจะใช้", () => {
  it("ยังไม่มีวันเกิด: ค้นหา · ขอเพื่อนคนแปลกหน้า · DM คนแปลกหน้า · เปิดรับ DM คนแปลกหน้า = age_required", async () => {
    const u = await unknownUser();
    const adult = await mkUser({ zone: "vn" });
    await env.DB.prepare("UPDATE profiles SET allow_stranger_dm = 1 WHERE id = ?").bind(adult).run();
    await expect(searchPeople(ctxOf(u), "abc")).rejects.toEqual(code("age_required"));
    await expect(sendFriendRequest(ctxOf(u), { user_id: adult })).rejects.toEqual(code("age_required"));
    await expect(startDm(ctxOf(u), adult)).rejects.toEqual(code("age_required"));
    await expect(updateMyProfile(ctxOf(u), { allow_stranger_dm: true })).rejects.toEqual(code("age_required"));
  });

  it("กรอกแล้ว = กฎตามอายุจริง: ผู้ใหญ่ทัก DM คนแปลกหน้าได้ · วัยรุ่นไม่ได้ · ต่ำกว่า 13 ไม่รับ · ตั้งได้ครั้งเดียว", async () => {
    const adult = await mkUser({ zone: "vn" });
    await env.DB.prepare("UPDATE profiles SET allow_stranger_dm = 1 WHERE id = ?").bind(adult).run();
    const a = await unknownUser();
    await expect(setBirthDate(ctxOf(a), birthForAge(10))).rejects.toEqual(code("under_minimum_age"));
    await expect(setBirthDate(ctxOf(a), "2999-01-01")).rejects.toEqual(code("birth_date_in_future"));
    const me = await setBirthDate(ctxOf(a), birthForAge(25));
    expect(me.age_group).toBe("adult");
    expect(await startDm(ctxOf(a), adult)).toBeTruthy();
    await expect(setBirthDate(ctxOf(a), birthForAge(30))).rejects.toEqual(code("birth_date_already_set"));
    const t = await unknownUser();
    expect((await setBirthDate(ctxOf(t), birthForAge(15))).age_group).toBe("teen");
    await expect(startDm(ctxOf(t), adult)).rejects.toEqual(code("dm_not_allowed"));
  });

  it("โซนไทยอายุ < 20 กรอกแล้ว → รอผู้ปกครองยินยอม (ตามเดิม)", async () => {
    const u = await unknownUser("th");
    const me = await setBirthDate(ctxOf(u), birthForAge(17));
    expect(me.account_status).toBe("pending_consent");
    expect((await getMyProfile(ctxOf(u))).parental_consent).toBe("required");
  });

  it("ห้อง 18+: ยังไม่มีวันเกิด = ซ่อน + นับให้หน้าเซิร์ฟเวอร์ · กรอก 18+ แล้วเห็น", async () => {
    const owner = await mkUser();
    const srv = { id: await S.createServer(ctxOf(owner), { name: "NS", country_zone: "th" }) };
    const ch = { id: await S.createChannel(ctxOf(owner), srv.id, { name: "adults" }) };
    await S.updateChannel(ctxOf(owner), ch.id, { nsfw: true });
    const u = await unknownUser();
    await env.DB.prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").bind(srv.id, u, Date.now()).run();
    expect((await S.listChannels(ctxOf(u), srv.id)).some((c) => c.id === ch.id)).toBe(false);
    expect(await S.ageLockedChannels(ctxOf(u), srv.id)).toBe(1);
    await setBirthDate(ctxOf(u), birthForAge(30));
    expect((await S.listChannels(ctxOf(u), srv.id)).some((c) => c.id === ch.id)).toBe(true);
    expect(await S.ageLockedChannels(ctxOf(u), srv.id)).toBe(0);
  });
});
