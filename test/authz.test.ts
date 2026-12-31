/**
 * Port ของ test สิทธิ์ 56 ข้อจาก Postgres RLS (test/db/rls.test.sql ใน PR #1) → ชั้นตรวจสิทธิ์ในโค้ด
 * เลข [n] ตรงกับลำดับข้อเดิม
 */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession, loginWithIdentity } from "../src/server/auth/session";
import { canDm } from "../src/server/authz";
import { blockUser, listMyBlocks } from "../src/server/services/blocks";
import { createGroupDm, startDm } from "../src/server/services/dm";
import { completeOnboarding, getMyProfile, getPublicProfile, listZones, updateMyProfile } from "../src/server/services/profiles";
import { reviewQueue, reviewReport, submitReport } from "../src/server/services/reports";
import { markRead } from "../src/server/services/rooms";
import * as S from "../src/server/services/servers";
import { ageAccount, birthForAge, ctxOf, mkUser } from "./helpers";

const room = (kind: "channel" | "dm", id: string) => `${kind}:${id}`;
const stub = (r: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(r));
const code = (c: string) => expect.objectContaining({ code: c });
/** เรียก RPC ของ Durable Object แล้วคืนข้อความ error (กัน unhandled rejection ของ RPC promise) */
async function rpcErr(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "no_error";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function befriend(x: string, y: string) {
  const [lo, hi] = x < y ? [x, y] : [y, x];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
}

let A: string, B: string, C: string, T: string, M: string;
let s1: string, s2: string, ch1: string, ch2: string, inv: string;

beforeAll(async () => {
  A = await loginWithIdentity(ctxOf(null), { provider: "google", providerAccountId: "g-alice", email: "alice@x.test", emailVerified: true, name: "Alice" });
  await completeOnboarding(ctxOf(A), { birth_date: "1995-05-05", country_zone: "th", username: "Alice_01" });
  await ageAccount(A);
  B = await mkUser();
  C = await mkUser({ zone: "vn" });
  // teen โซนอื่น (vn) = teen-by-default · teen โซนไทยทดสอบแยกใน consent.test.ts
  T = await mkUser({ onboard: false });
  M = await mkUser({ admin: true });
});

describe("โปรไฟล์ / onboarding", () => {
  it("[1][2] สมัครแล้วมีโปรไฟล์ ชื่อจาก OAuth", async () => {
    const me = await getMyProfile(ctxOf(A));
    expect(me.id).toBe(A);
    expect(me.display_name).toBe("Alice");
  });
  it("[3][4] อายุ ≥18 = adult · username ตัวเล็ก", async () => {
    const me = await getMyProfile(ctxOf(A));
    expect(me.age_group).toBe("adult");
    expect(me.username).toBe("alice_01");
  });
  it("[5][7] แก้ birth_date / age_group เองไม่ได้", async () => {
    await updateMyProfile(ctxOf(A), { birth_date: "2015-01-01", age_group: "teen" } as never);
    const me = await getMyProfile(ctxOf(A));
    expect(me.birth_date).toBe("1995-05-05");
    expect(me.age_group).toBe("adult");
  });
  it("[6] โปรไฟล์คนอื่นไม่มี birth_date / age_group / allow_stranger_dm", async () => {
    const p = await getPublicProfile(ctxOf(B), A);
    expect(Object.keys(p).sort()).toEqual(["avatar_url", "country_zone", "created_at", "display_name", "id", "username"]);
  });
  it("[8] ไม่มี API แก้โปรไฟล์คนอื่น", async () => {
    const s = await createSession(ctxOf(B), B);
    const res = await SELF.fetch(`https://example.com/api/users/${A}`, {
      method: "PATCH",
      headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com" },
      body: JSON.stringify({ display_name: "hacked" }),
    });
    expect(res.status).toBe(404);
    expect((await getMyProfile(ctxOf(A))).display_name).toBe("Alice");
  });
  it("[9] อายุ < 13 สมัครไม่ได้", async () => {
    await expect(completeOnboarding(ctxOf(T), { birth_date: birthForAge(10), country_zone: "vn", username: "kid01" })).rejects.toEqual(code("under_minimum_age"));
  });
  it("[10] อายุ 15 = teen", async () => {
    await completeOnboarding(ctxOf(T), { birth_date: birthForAge(15), country_zone: "vn", username: "teen01" });
    expect((await getMyProfile(ctxOf(T))).age_group).toBe("teen");
  });
  it("[11] onboarding ซ้ำไม่เปลี่ยนวันเกิด", async () => {
    await completeOnboarding(ctxOf(T), { birth_date: "1990-01-01", country_zone: "vn", username: "teen01" });
    expect((await getMyProfile(ctxOf(T))).age_group).toBe("teen");
  });
  it("[12] teen เปิด DM คนแปลกหน้าไม่ได้", async () => {
    await updateMyProfile(ctxOf(T), { allow_stranger_dm: true });
    expect((await getMyProfile(ctxOf(T))).allow_stranger_dm).toBe(false);
  });
});

describe("เซิร์ฟเวอร์ / ห้อง / ลิงก์เชิญ / บทบาท", () => {
  beforeAll(async () => {
    s1 = await S.createServer(ctxOf(A), { name: "Thai FPS", country_zone: "th", description: "ทดสอบ", is_discoverable: true });
    s2 = await S.createServer(ctxOf(A), { name: "Secret Club", country_zone: "th" });
    ch1 = (await S.listChannels(ctxOf(A), s1))[0].id;
    ch2 = (await S.listChannels(ctxOf(A), s2))[0].id;
    inv = await S.createInvite(ctxOf(A), s2, { max_uses: 1 });
  });
  it("[13][14][15] สร้างห้อง general + owner + บทบาท 3 แบบ", async () => {
    expect((await S.listChannels(ctxOf(A), s1)).map((c) => c.name)).toEqual(["general"]);
    expect((await S.getServer(ctxOf(A), s1)).my_role).toBe("owner");
    expect((await S.listRoles(ctxOf(A), s1)).map((r) => r.key)).toEqual(["owner", "admin", "member"]);
  });
  it("[16] บัญชีที่ยังไม่ onboard สร้างเซิร์ฟเวอร์ไม่ได้", async () => {
    const u = await mkUser({ onboard: false });
    await expect(S.createServer(ctxOf(u), { name: "x1", country_zone: "th" })).rejects.toEqual(code("onboarding_required"));
  });
  it("[17] เพิ่มคนอื่นเข้าเซิร์ฟเวอร์ไม่ได้ (join ใส่ได้เฉพาะตัวเอง)", async () => {
    const u = await mkUser();
    await S.joinDiscoverableServer(ctxOf(u), s1);
    expect((await S.listMembers(ctxOf(u), s1)).some((m) => m.user_id === C)).toBe(false);
  });
  it("[18][19] เห็นเซิร์ฟเวอร์ discoverable · ไม่เห็นเซิร์ฟเวอร์ลับ", async () => {
    expect((await S.getServer(ctxOf(B), s1)).id).toBe(s1);
    await expect(S.getServer(ctxOf(B), s2)).rejects.toEqual(code("not_found"));
    expect((await S.discoverServers(ctxOf(B), "th")).map((s) => s.id)).toContain(s1);
    expect((await S.discoverServers(ctxOf(B), "th")).map((s) => s.id)).not.toContain(s2);
  });
  it("[20] ไม่เห็นห้องของเซิร์ฟเวอร์ที่ไม่ได้เป็นสมาชิก", async () => {
    await expect(S.listChannels(ctxOf(B), s2)).rejects.toEqual(code("not_a_member"));
  });
  it("[21] ไม่เห็นลิงก์เชิญ", async () => {
    await expect(S.listInvites(ctxOf(B), s2)).rejects.toEqual(code("not_a_member"));
  });
  it("[22] ส่งข้อความในห้องที่ไม่ได้เป็นสมาชิกไม่ได้", async () => {
    expect(await rpcErr(() => stub(room("channel", ch2)).sendMessage(room("channel", ch2), B, { content: "hi" }))).toContain("room_forbidden");
  });
  it("[23] โค้ดเชิญผิด = error", async () => {
    await expect(S.joinServer(ctxOf(B), "nope")).rejects.toEqual(code("invite_invalid"));
  });
  it("[24] เข้าด้วยลิงก์เชิญ = member", async () => {
    expect(await S.joinServer(ctxOf(B), inv)).toBe(s2);
    expect((await S.getServer(ctxOf(B), s2)).my_role).toBe("member");
  });
  it("[25] member สร้างห้องไม่ได้", async () => {
    await expect(S.createChannel(ctxOf(B), s2, { name: "x" })).rejects.toEqual(code("forbidden"));
  });
  it("[26] member ตั้งตัวเองเป็น admin ไม่ได้", async () => {
    await expect(S.setMemberRole(ctxOf(B), s2, B, "admin")).rejects.toEqual(code("forbidden"));
  });
  it("[27] ลิงก์เชิญครบ max_uses ใช้ไม่ได้", async () => {
    await expect(S.joinServer(ctxOf(C), inv)).rejects.toEqual(code("invite_invalid"));
  });
  it("[28] เข้าเซิร์ฟเวอร์ลับจาก Discover ไม่ได้", async () => {
    await expect(S.joinDiscoverableServer(ctxOf(C), s2)).rejects.toEqual(code("server_not_discoverable"));
  });
  it("[29] owner ตั้ง admin → admin สร้างห้องได้", async () => {
    await S.setMemberRole(ctxOf(A), s2, B, "admin");
    await S.createChannel(ctxOf(B), s2, { name: "scrims" });
    expect((await S.listChannels(ctxOf(B), s2)).map((c) => c.name)).toContain("scrims");
  });
  it("[30] admin เตะ owner ไม่ได้", async () => {
    await expect(S.kickMember(ctxOf(B), s2, A)).rejects.toEqual(code("forbidden"));
  });
  it("[31] member_count ถูกต้อง", async () => {
    expect((await S.getServer(ctxOf(A), s2)).member_count).toBe(2);
  });
  it("+ ลิงก์เชิญที่ยกเลิก/หมดอายุใช้ไม่ได้", async () => {
    const c1 = await S.createInvite(ctxOf(A), s1);
    await S.revokeInvite(ctxOf(A), c1);
    await expect(S.joinServer(ctxOf(C), c1)).rejects.toEqual(code("invite_invalid"));
    const c2 = await S.createInvite(ctxOf(A), s1, { expires_in_hours: -1 });
    await expect(S.joinServer(ctxOf(C), c2)).rejects.toEqual(code("invite_invalid"));
  });
});

describe("ข้อความ (Durable Object)", () => {
  let m1: string;
  it("[32] ส่งข้อความในนามคนอื่นไม่ได้ (DO ตรวจ userId กับ D1)", async () => {
    m1 = (await stub(room("channel", ch2)).sendMessage(room("channel", ch2), B, { content: "สวัสดี" })).id;
    expect(await rpcErr(() => stub(room("channel", ch2)).sendMessage(room("channel", ch2), C, { content: "ปลอม" }))).toContain("room_forbidden");
  });
  it("[33] แก้ข้อความ = ตั้ง edited_at", async () => {
    const m = await stub(room("channel", ch2)).editMessage(B, m1, "สวัสดีครับ");
    expect(m.edited_at).not.toBeNull();
  });
  it("[34] ย้ายข้อความข้ามห้องไม่ได้ (DO ผูกห้องเดียว)", async () => {
    expect(await rpcErr(() => stub(room("channel", ch2)).sendMessage(room("channel", ch1), A, { content: "x" }))).toContain("room_mismatch");
    expect(await rpcErr(() => stub(room("channel", ch1)).editMessage(A, m1, "x"))).not.toBe("no_error");
  });
  it("[35] แก้ข้อความคนอื่นไม่ได้", async () => {
    expect(await rpcErr(() => stub(room("channel", ch2)).editMessage(A, m1, "hacked"))).toContain("forbidden");
    expect((await stub(room("channel", ch2)).getMessage(m1, false))?.content).toBe("สวัสดีครับ");
  });
  it("[36] mark_read บันทึก", async () => {
    await markRead(ctxOf(A), room("channel", ch2));
    const r = await env.DB.prepare("SELECT count(*) AS n FROM read_states WHERE user_id = ?").bind(A).first<{ n: number }>();
    expect(r?.n).toBe(1);
  });
  it("[37] owner ลบข้อความในเซิร์ฟเวอร์ได้ (ซ่อน แต่เก็บไว้ให้คิวรีวิว)", async () => {
    await stub(room("channel", ch2)).hideMessage(m1, A, false);
    const pub = await stub(room("channel", ch2)).getMessage(m1, false);
    expect(pub?.deleted_at).not.toBeNull();
    expect(pub?.content).toBeNull();
    expect((await stub(room("channel", ch2)).getMessage(m1, true))?.content).toBe("สวัสดีครับ");
  });
  it("[38] คนนอกไม่เห็นข้อความ", async () => {
    expect(await rpcErr(() => stub(room("channel", ch2)).historyFor(room("channel", ch2), C, null))).toContain("room_forbidden");
  });
});

describe("DM / teen-by-default / บล็อก", () => {
  let dm1: string;
  it("[39] คนแปลกหน้า DM ไม่ได้ (ค่าเริ่มต้นปิด)", async () => {
    await expect(startDm(ctxOf(C), A)).rejects.toEqual(code("dm_not_allowed"));
  });
  it("[40] ผู้ใหญ่เปิดรับ → DM ได้ และไม่สร้างซ้ำ", async () => {
    await updateMyProfile(ctxOf(A), { allow_stranger_dm: true });
    dm1 = await startDm(ctxOf(C), A);
    expect(await startDm(ctxOf(A), C)).toBe(dm1);
    await stub(room("dm", dm1)).sendMessage(room("dm", dm1), C, { content: "hey" });
  });
  it("[41] teen DM ผู้ใหญ่แปลกหน้าไม่ได้ แม้ผู้ใหญ่เปิดรับ", async () => {
    await expect(startDm(ctxOf(T), A)).rejects.toEqual(code("dm_not_allowed"));
  });
  it("[42] คนนอกไม่เห็น DM", async () => {
    expect(await rpcErr(() => stub(room("dm", dm1)).historyFor(room("dm", dm1), T, null))).toContain("room_forbidden");
  });
  it("[43] อยู่เซิร์ฟเวอร์เดียวกัน: ผู้ใหญ่ทั้งคู่ DM ได้ · ไม่รู้อายุ/teen DM ไม่ได้จนกว่าเป็นเพื่อน (#chat-pr-sweep-review)", async () => {
    await S.joinDiscoverableServer(ctxOf(T), s1);
    await S.joinDiscoverableServer(ctxOf(B), s1);
    await expect(startDm(ctxOf(T), A)).rejects.toEqual(code("dm_not_allowed"));
    await expect(startDm(ctxOf(A), T)).rejects.toEqual(code("dm_not_allowed"));
    expect(await startDm(ctxOf(B), A)).toBeTruthy();
    await befriend(T, A);
    expect(await startDm(ctxOf(T), A)).toBeTruthy();
  });
  it("[44] ถูกบล็อกส่ง DM ไม่ได้", async () => {
    await blockUser(ctxOf(A), C);
    expect(await rpcErr(() => stub(room("dm", dm1)).sendMessage(room("dm", dm1), C, { content: "still?" }))).toContain("blocked");
    expect(await canDm(env.DB, C, A, Date.now())).toBe(false);
  });
  it("[45] ไม่เห็นว่าใครบล็อกตัวเอง", async () => {
    expect(await listMyBlocks(ctxOf(C))).toEqual([]);
    expect((await listMyBlocks(ctxOf(A))).map((b) => b.blocked_id)).toEqual([C]);
  });
  it("[46] กลุ่ม DM 3 คน", async () => {
    await S.joinDiscoverableServer(ctxOf(B), s1);
    await befriend(B, T); // T ไม่รู้อายุ = เข้ากลุ่มได้เฉพาะกับเพื่อน
    const g = await createGroupDm(ctxOf(B), [A, T], "squad");
    const n = await env.DB.prepare("SELECT count(*) AS n FROM dm_members WHERE thread_id = ?").bind(g).first<{ n: number }>();
    expect(n?.n).toBe(3);
  });
  it("[47] กลุ่ม DM ใส่คนที่ DM ไม่ได้ไม่ได้", async () => {
    await expect(createGroupDm(ctxOf(B), [A, C])).rejects.toEqual(code("dm_not_allowed"));
  });
  it("+ กลุ่ม DM สูงสุด 10 คน", async () => {
    const others = await Promise.all(Array.from({ length: 10 }, () => mkUser()));
    for (const o of others) await S.joinDiscoverableServer(ctxOf(o), s1);
    await S.joinDiscoverableServer(ctxOf(B), s1);
    await expect(createGroupDm(ctxOf(B), others)).rejects.toEqual(code("group_size_invalid"));
    expect(await createGroupDm(ctxOf(B), others.slice(0, 9))).toBeTruthy();
  });
});

describe("รายงาน / คิวรีวิว", () => {
  let dm1: string, msgId: string, r1: string;
  beforeAll(async () => {
    const u = await mkUser();
    const v = await mkUser();
    await updateMyProfile(ctxOf(v), { allow_stranger_dm: true });
    dm1 = await startDm(ctxOf(u), v);
    msgId = (await stub(room("dm", dm1)).sendMessage(room("dm", dm1), u, { content: "hey" })).id;
    r1 = await submitReport(ctxOf(v), { target_type: "message", target_id: msgId, room: room("dm", dm1), reason: "harassment", details: "ทดสอบ" });
  });
  it("[48] รายงานเก็บ snapshot", async () => {
    const r = await env.DB.prepare("SELECT snapshot FROM reports WHERE id = ?").bind(r1).first<{ snapshot: string }>();
    expect(JSON.parse(r!.snapshot).content).toBe("hey");
  });
  it("[49] ผู้ใช้ทั่วไปรีวิวรายงานไม่ได้", async () => {
    await expect(reviewReport(ctxOf(A), r1, "actioned")).rejects.toEqual(code("forbidden"));
    await expect(reviewQueue(ctxOf(A))).rejects.toEqual(code("forbidden"));
  });
  it("[50] ไม่เห็นรายงานของคนอื่น", async () => {
    const res = await SELF.fetch("https://example.com/api/reports/mine", { headers: await cookie(B) });
    expect(((await res.json()) as unknown[]).length).toBe(0);
  });
  it("[51] รายงานข้อความที่มองไม่เห็นไม่ได้", async () => {
    await expect(submitReport(ctxOf(B), { target_type: "message", target_id: msgId, room: room("dm", dm1), reason: "spam" })).rejects.toEqual(code("target_not_visible"));
  });
  it("[52][53] แอดมินเห็นคิวรีวิว และปิดรายงานได้", async () => {
    expect((await reviewQueue(ctxOf(M))).map((r) => r.id)).toContain(r1);
    await reviewReport(ctxOf(M), r1, "actioned", "เตือนแล้ว");
    expect((await reviewQueue(ctxOf(M), "actioned")).map((r) => r.id)).toContain(r1);
  });
});

describe("anon (ไม่ได้ล็อกอิน)", () => {
  it("[54] anon อ่านโปรไฟล์ไม่ได้", async () => {
    await expect(getPublicProfile(ctxOf(null), A)).rejects.toEqual(code("not_authenticated"));
    expect((await SELF.fetch(`https://example.com/api/users/${A}`)).status).toBe(401);
  });
  it("[55] anon สร้างเซิร์ฟเวอร์ไม่ได้", async () => {
    const res = await SELF.fetch("https://example.com/api/servers", {
      method: "POST",
      headers: { Origin: "https://example.com" },
      body: JSON.stringify({ name: "x1", country_zone: "th" }),
    });
    expect(res.status).toBe(410); // #chat-simple: ปิดทุกคน
    await expect(S.createServer(ctxOf(null), { name: "x1", country_zone: "th" })).rejects.toEqual(code("not_authenticated"));
  });
  it("[56] anon อ่านโซนประเทศได้", async () => {
    expect((await listZones(ctxOf(null))).length).toBeGreaterThan(0);
    expect((await SELF.fetch("https://example.com/api/zones")).status).toBe(200);
  });
});

async function cookie(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com" };
}
