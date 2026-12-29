/** #party-post (issue #226): โพสต์ชวนเข้าตี้ — สิทธิ์ · ที่นั่ง · กดพร้อมกัน · กลุ่มแชท · ผู้เยาว์ · ปิดรับ/หมดเวลา · ส่งออก/ลบ */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ageCutoff, ageOn } from "../src/server/authz";
import type { Ctx } from "../src/server/ctx";
import { blockUser } from "../src/server/services/blocks";
import { deleteAccount } from "../src/server/services/consent";
import { addGroupMembers, leaveGroupDm, removeGroupMember } from "../src/server/services/dm";
import { unfriend } from "../src/server/services/friends";
import { closeParty, joinParty, meetOption } from "../src/server/services/party";
import { createPost, deletePost, listPosts } from "../src/server/services/posts";
import { exportMyData } from "../src/server/services/privacy";
import { reviewQueue, submitReport } from "../src/server/services/reports";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const on = (uid: string, now?: number): Ctx => {
  const c = ctxOf(uid);
  return { ...c, env: { ...c.env, TIMELINE_ENABLED: "1" }, ...(now ? { now: () => now } : {}) };
};
const befriend = (a: string, b: string) => env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (min(?1, ?2), max(?1, ?2), 0)").bind(a, b).run();
const noBirth = (id: string) => env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(id).run();
/** ผู้เยาว์ที่ใช้งานได้ (โซนไทยต้องผู้ปกครองยินยอม) */
const mkTeen = async () => {
  const id = await mkUser({ birth: birthForAge(15) });
  await env.DB.prepare("UPDATE profiles SET parental_consent = 'granted' WHERE id = ?").bind(id).run();
  return id;
};
const party = async (uid: string, p: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, now?: number) =>
  (await createPost(on(uid, now), { id: crypto.randomUUID(), body: "", audience: "friends", party: { kind: "game", topic: "Valorant", slots: 5, ...p }, ...extra })).id;
const see = async (uid: string, id: string, now?: number) => (await listPosts(on(uid, now))).posts.find((p) => p.id === id)?.party;
const join = (uid: string, id: string, now?: number) => joinParty(on(uid, now), id);
const people = async (room: string) => (await env.DB.prepare("SELECT user_id FROM dm_members WHERE thread_id = ?").bind(room.slice(3)).all<{ user_id: string }>()).results.map((r) => r.user_id).sort();
const threads = (host: string) => env.DB.prepare("SELECT count(*) AS n FROM dm_threads WHERE created_by = ?").bind(host).first<number>("n");
/** คนชวน + เพื่อน n คน (เพื่อนไม่รู้จักกันเอง) */
async function crew(n: number) {
  const host = await mkUser();
  const f = await Promise.all(Array.from({ length: n }, () => mkUser()));
  for (const x of f) await befriend(host, x);
  return { host, f };
}

describe("เข้าร่วม → กลุ่มแชท", () => {
  it("คนแรกสร้างกลุ่ม คนถัดไปเข้ากลุ่มเดิม · กดซ้ำ = ห้องเดิม · ชื่อกลุ่ม = เรื่องที่ชวน", async () => {
    const { host, f: [a, b] } = await crew(2);
    const id = await party(host);
    expect(await see(a, id)).toMatchObject({ kind: "game", topic: "Valorant", slots: 5, joined: 1, state: "open", room: null, closed: false });
    expect(await threads(host)).toBe(0);
    const { room } = await join(a, id);
    expect((await join(a, id)).room).toBe(room);
    expect((await join(b, id)).room).toBe(room);
    expect(await people(room)).toEqual([host, a, b].sort());
    expect(await threads(host)).toBe(1);
    expect(await env.DB.prepare("SELECT name, is_group FROM dm_threads WHERE id = ?").bind(room.slice(3)).first()).toEqual({ name: "Valorant", is_group: 1 });
    expect(await see(b, id)).toMatchObject({ joined: 3, state: "in", room });
    await expect(join(host, await party(host))).rejects.toThrow("party_own");
  });

  it("กดพร้อมกันที่ที่นั่งสุดท้าย = เข้าได้คนเดียว · กดพร้อมกันตอนกลุ่มยังไม่เกิด = กลุ่มเดียว", async () => {
    const { host, f } = await crew(6);
    const id = await party(host, { slots: 4 });
    const r = await Promise.allSettled(f.map((x) => join(x, id)));
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(3);
    expect(r.filter((x) => x.status === "rejected").every((x) => (x as PromiseRejectedResult).reason.code === "party_full")).toBe(true);
    expect(await threads(host)).toBe(1);
    const out = f[r.findIndex((x) => x.status === "rejected")];
    expect(await see(out, id)).toMatchObject({ joined: 4, state: "full", room: null, closed: false });
    const same = await party(host);
    const twice = await Promise.all(Array.from({ length: 4 }, () => join(f[0], same)));
    expect(new Set(twice.map((x) => x.room)).size).toBe(1);
    expect((await people(twice[0].room)).length).toBe(2);
  });

  it("ออกจากกลุ่ม = ที่นั่งว่าง · คนที่ออก/ถูกเอาออกกดกลับเองไม่ได้ แต่เพื่อนเพิ่มกลับได้ · คนชวนออก = ปิดรับ", async () => {
    const { host, f: [a, b, c] } = await crew(3);
    const id = await party(host, { slots: 3 });
    const { room } = await join(a, id);
    await join(b, id);
    await expect(join(c, id)).rejects.toThrow("party_full");
    await removeGroupMember(on(host), room.slice(3), a);
    expect(await see(a, id)).toMatchObject({ state: "left", room: null, joined: 2 });
    await expect(join(a, id)).rejects.toThrow("party_left");
    await leaveGroupDm(on(b), room.slice(3));
    await join(c, id);
    await addGroupMembers(on(host), room.slice(3), [a]);
    expect((await see(a, id))?.state).toBe("in");
    await removeGroupMember(on(host), room.slice(3), a);
    await leaveGroupDm(on(host), room.slice(3));
    const d = await mkUser();
    await befriend(host, d);
    expect((await see(d, id))?.state).toBe("closed");
    await expect(join(d, id)).rejects.toThrow("party_closed");
    expect(await people(room)).toEqual([c]);
  });
});

describe("ใครเข้าได้ (ตรวจที่ server ตอนกด)", () => {
  it("มองไม่เห็นโพสต์ = เข้าไม่ได้ (คนนอก · ซ่อน · เลิกเป็นเพื่อน · ลบโพสต์) และไม่มีกลุ่มเกิด", async () => {
    const { host, f: [a, b] } = await crew(2);
    const out = await mkUser();
    const hidden = await party(host, {}, { audience: "except", people: [a] });
    for (const x of [out, a]) await expect(join(x, hidden)).rejects.toMatchObject({ status: 404 });
    const id = await party(host);
    await unfriend(on(host), a);
    await expect(join(a, id)).rejects.toMatchObject({ status: 404 });
    await deletePost(on(host), id);
    await expect(join(b, id)).rejects.toMatchObject({ status: 404 });
    expect(await threads(host)).toBe(0);
    await expect(join(b, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  });

  it("บล็อกกับสมาชิกคนใดคนหนึ่ง (สองทาง) = เข้าไม่ได้ ตอบกลาง ๆ · กดพร้อมกันก็หลุดเข้าคู่ไม่ได้", async () => {
    const { host, f: [a, b, c] } = await crew(3);
    const id = await party(host);
    await blockUser(on(b), a); // b บล็อก a
    await blockUser(on(a), c); // a บล็อก c
    await join(a, id);
    for (const x of [b, c]) await expect(join(x, id)).rejects.toMatchObject({ code: "party_unavailable", status: 409 });
    for (let i = 0; i < 5; i++) {
      const p = await party(host);
      const r = await Promise.allSettled([join(a, p), join(b, p)]);
      expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    }
  });

  it("ผู้เยาว์/ไม่รู้อายุ ต้องเป็นเพื่อนกับทุกคนในตี้ (ทั้งขาเข้าและคนที่อยู่ก่อน) · คำตอบเหมือนกรณีบล็อก · กดพร้อมกันก็ไม่หลุด", async () => {
    const { host, f: [adult, adult2, unknown] } = await crew(3);
    const teen = await mkTeen();
    await befriend(host, teen);
    await noBirth(unknown);
    const withAdult = await party(host);
    await join(adult, withAdult);
    for (const x of [teen, unknown]) await expect(join(x, withAdult)).rejects.toMatchObject({ code: "party_unavailable" });
    await befriend(adult, teen);
    await join(teen, withAdult);
    await expect(join(adult2, withAdult)).rejects.toMatchObject({ code: "party_unavailable" }); // ผู้ใหญ่แปลกหน้าเข้ากลุ่มที่มีเด็กไม่ได้
    for (let i = 0; i < 5; i++) {
      const p = await party(host);
      const r = await Promise.allSettled([join(unknown, p), join(adult2, p)]);
      expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    }
  });

  it("ไปด้วยกัน: ผู้เยาว์/ไม่รู้อายุ โพสต์ไม่ได้ ไม่เห็น เข้าไม่ได้ รายงานไม่ได้ · เพิ่มผ่านเมนูกลุ่มก็ไม่ได้", async () => {
    const { host, f: [adult, unknown] } = await crew(2);
    const teen = await mkTeen();
    await befriend(host, teen);
    await befriend(adult, teen);
    await befriend(adult, unknown); // เป็นเพื่อนกับทุกคนแล้วก็ยังเข้าไม่ได้
    await noBirth(unknown);
    const meet = { kind: "meet", topic: "ดูหนังที่สยาม" };
    await expect(party(unknown, meet)).rejects.toMatchObject({ code: "age_required", status: 403 });
    await expect(party(teen, meet)).rejects.toMatchObject({ code: "party_adults_only", status: 403 });
    expect(await Promise.all([host, unknown, teen].map((x) => meetOption(on(x), x)))).toEqual(["yes", "ask", "no"]);
    const id = await party(host, meet);
    for (const x of [unknown, teen]) {
      expect(await see(x, id)).toBeUndefined();
      await expect(join(x, id)).rejects.toMatchObject({ status: 404 });
      await expect(submitReport(on(x), { target_type: "post", target_id: id, reason: "spam" } as never)).rejects.toThrow("target_not_visible");
    }
    const { room } = await join(adult, id);
    for (const x of [unknown, teen]) await expect(addGroupMembers(on(host), room.slice(3), [x])).rejects.toThrow("dm_not_allowed");
    expect(await people(room)).toEqual([host, adult].sort());
  });

  it("เส้นแบ่งอายุใน SQL ตรงกับ ageOn ทุกวันรอบวันเกิด (รวม 29 ก.พ.)", () => {
    for (const now of ["2028-02-28", "2028-02-29", "2028-03-01", "2027-02-28", "2027-03-01", "2026-12-31"].map((d) => Date.parse(`${d}T12:00:00Z`)))
      for (let k = -3; k <= 3; k++) {
        const t = new Date(now);
        const b = new Date(Date.UTC(t.getUTCFullYear() - 18, t.getUTCMonth(), t.getUTCDate() + k)).toISOString().slice(0, 10);
        expect(b <= ageCutoff(18, now), `${b} @ ${now}`).toBe(ageOn(b, now) >= 18);
      }
  });

  it("คำตอบฟีดไม่มีวันเกิด กลุ่มอายุ รายชื่อคนในตี้ หรือรหัสกลุ่มก่อนเข้า", async () => {
    const { host, f: [a, b] } = await crew(2);
    const id = await party(host);
    const { room } = await join(a, id);
    const raw = JSON.stringify(await listPosts(on(b)));
    expect(raw).not.toMatch(/birth|age|thread|audience/);
    expect(raw).not.toContain(room.slice(3));
    expect(raw).not.toContain(a);
  });
});

describe("เวลา ปิดรับ ข้อมูลที่กรอก", () => {
  it("24 ชม. หลังเวลาเริ่ม = ปิดเอง (คิดตอนอ่าน) · คนที่อยู่แล้วยังเปิดแชทได้", async () => {
    const { host, f: [a, b] } = await crew(2);
    const t = Date.now();
    const id = await party(host, { starts_at: t + 2 * HOUR });
    await join(a, id);
    expect((await see(b, id, t + 26 * HOUR - 1000))?.state).toBe("open");
    const late = t + 26 * HOUR + 1000;
    expect((await see(b, id, late))?.state).toBe("over");
    await expect(join(b, id, late)).rejects.toThrow("party_over");
    expect((await see(a, id, late))?.state).toBe("in");
  });

  it("ปิดรับได้เฉพาะคนชวน · กลุ่มอยู่ต่อ · ลบโพสต์แล้วกลุ่มยังอยู่", async () => {
    const { host, f: [a, b] } = await crew(2);
    const id = await party(host);
    const { room } = await join(a, id);
    await expect(closeParty(on(a), id)).rejects.toMatchObject({ status: 404 });
    await closeParty(on(host), id);
    await closeParty(on(host), id);
    await expect(join(b, id)).rejects.toThrow("party_closed");
    await deletePost(on(host), id);
    expect(await people(room)).toEqual([host, a].sort());
  });

  it("กรอกผิด = ปฏิเสธ ไม่มีโพสต์เกิด · ส่งซ้ำ id เดิม = ตี้เดียว · ข้อความธรรมดายังต้องมีเนื้อหา", async () => {
    const host = await mkUser();
    const now = Date.now();
    for (const bad of [{ kind: "x" }, { topic: " " }, { topic: "ก".repeat(61) }, { slots: 1 }, { slots: 11 }, { slots: 2.5 }]) await expect(party(host, bad)).rejects.toThrow("invalid_party");
    for (const starts_at of [now - HOUR, now + 8 * DAY, "x"]) await expect(party(host, { starts_at })).rejects.toThrow("invalid_party_time");
    await expect(party(host, {}, { audience: "me" })).rejects.toThrow("invalid_audience");
    await expect(party(host, {}, { party: null })).rejects.toThrow("empty_message");
    expect((await listPosts(on(host), { mine: true })).posts).toEqual([]);
    const id = crypto.randomUUID();
    for (let i = 0; i < 2; i++) await party(host, { topic: "  Valo\n rant " }, { id });
    const mine = (await listPosts(on(host), { mine: true })).posts;
    expect(mine.length).toBe(1);
    expect(mine[0].party).toMatchObject({ topic: "Valo rant", state: "open", joined: 1 });
  });

  it("สวิตช์ปิด = 404 · รายงานมีเรื่องที่ชวน · ส่งออกข้อมูล · ลบบัญชีคนชวน = โพสต์หาย กลุ่มอยู่", async () => {
    const { host, f: [a] } = await crew(1);
    const id = await party(host, { topic: "หัวข้อไม่ดี" });
    await expect(joinParty(ctxOf(a), id)).rejects.toMatchObject({ status: 404 });
    await expect(closeParty(ctxOf(host), id)).rejects.toMatchObject({ status: 404 });
    const { room } = await join(a, id);
    const rid = await submitReport(on(a), { target_type: "post", target_id: id, reason: "spam" } as never);
    const admin = await mkUser({ admin: true });
    expect(JSON.parse((await reviewQueue(on(admin))).find((r) => r.id === rid)!.snapshot!)).toMatchObject({ post: { party_topic: "หัวข้อไม่ดี" } });
    expect(await exportMyData(on(host))).toMatchObject({ timeline_posts: [{ party_kind: "game", party_topic: "หัวข้อไม่ดี", party_slots: 5 }] });
    await deleteAccount(ctxOf(host), host);
    expect(await env.DB.prepare("SELECT 1 FROM post_parties WHERE post_id = ?").bind(id).first()).toBeNull();
    expect(await people(room)).toEqual([a]);
  });
});

it("แถว D1 ต่อการเปิดฟีด: ทั้งหน้าเป็นโพสต์ชวนที่มี 10 คน เทียบโพสต์ธรรมดา", async () => {
  const { host, f } = await crew(9);
  const read = async () => {
    let rows = 0;
    const wrap = (st: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(st, {
        get: (t, k) =>
          k === "bind" ? (...a: unknown[]) => wrap(t.bind(...a))
          : k === "all" ? async () => { const r = await t.all(); rows += r.meta.rows_read; return r; }
          : k === "first" ? async () => { const r = await t.all(); rows += r.meta.rows_read; return r.results[0] ?? null; }
          : Reflect.get(t, k),
      });
    const page = await listPosts({ ...on(f[0]), db: { prepare: (q: string) => wrap(env.DB.prepare(q)) } as unknown as D1Database });
    expect(page.posts.length).toBe(20);
    return rows;
  };
  const ids = Array.from({ length: 20 }, () => crypto.randomUUID());
  const J = JSON.stringify(ids);
  await env.DB.prepare("INSERT INTO posts (id, author_id, body, audience, created_at) SELECT value, ?2, 'x', 'friends', ?3 + key FROM json_each(?1)").bind(J, host, Date.now() - HOUR).run();
  const plain = await read();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO post_parties (post_id, kind, topic, starts_at, slots, thread_id) SELECT value, 'game', 'x', ?2, 10, 't' || value FROM json_each(?1)").bind(J, Date.now()),
    env.DB.prepare("INSERT INTO dm_threads (id, is_group, name, created_by, created_at) SELECT 't' || value, 1, 'x', ?2, 0 FROM json_each(?1)").bind(J, host),
    env.DB.prepare("INSERT INTO dm_members (thread_id, user_id, joined_at) SELECT 't' || a.value, b.value, 0 FROM json_each(?1) a, json_each(?2) b").bind(J, JSON.stringify([host, ...f])),
  ]);
  const full = await read();
  console.log(`[party rows] plain=${plain} full=${full}`);
  expect(full - plain).toBeLessThan(20 * 20); // ≤ 20 แถวต่อโพสต์ชวนที่คนเต็ม
});
