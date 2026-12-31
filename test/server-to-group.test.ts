/** #server-to-group (issue #248): ห้องเซิร์ฟเวอร์เดิม → กลุ่มแชท · กติกาเดิมของ createGroupDm ครบ · กลุ่มเดียวเสมอ · ไม่แตะห้องเดิม */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { blockUser } from "../src/server/services/blocks";
import { listChats } from "../src/server/services/chats";
import * as D from "../src/server/services/dm";
import { groupIdOf, serverToGroup, toGroupOffer } from "../src/server/services/server-to-group";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const BLOCKED = code("to_group_blocked");
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
const n = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<number>("n");
const befriend = (a: string, b: string) => run("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (min(?1, ?2), max(?1, ?2), 0)", a, b);
const users = (k: number) => Promise.all(Array.from({ length: k }, () => mkUser()));
const teen = () => mkUser({ birth: birthForAge(15), zone: "vn" });

/** เซิร์ฟเวอร์ที่มีอยู่ก่อนปิด: คนแรก = เจ้าของ */
async function server(people: string[], name = "แก๊งเดิม") {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO servers (id, owner_id, name, country_zone, created_at) VALUES (?, ?, ?, 'th', 0)").bind(id, people[0], name),
    ...people.map((u, i) => env.DB.prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").bind(id, u, i ? "member" : "owner", i)),
    ...["general", "two"].map((c, i) => env.DB.prepare("INSERT INTO channels (id, server_id, name, position, created_at) VALUES (?, ?, ?, ?, 0)").bind(crypto.randomUUID(), id, c, i)),
  ]);
  return id;
}
const members = async (g: string) => (await env.DB.prepare("SELECT user_id FROM dm_members WHERE thread_id = ?").bind(g).all<{ user_id: string }>()).results.map((r) => r.user_id).sort();
const noGroup = async (s: string) => expect(await n("SELECT count(*) AS n FROM dm_threads WHERE id = ?", await groupIdOf(s))).toBe(0);

describe("ใครเห็นปุ่ม", () => {
  it("เจ้าของ: 1 คน = ไม่มี · 2 คน = แชทส่วนตัว · 3 และ 10 คน = กลุ่ม · 11 คน = ไม่มี", async () => {
    const p = await users(11);
    const offer = async (k: number) => toGroupOffer(ctxOf(p[0]), await server(p.slice(0, k)));
    expect(await offer(1)).toBeNull();
    expect(await offer(2)).toEqual({ kind: "dm", peer: p[1] });
    expect(await offer(3)).toEqual({ kind: "group", name: "แก๊งเดิม" });
    expect(await offer(10)).toEqual({ kind: "group", name: "แก๊งเดิม" });
    expect(await offer(11)).toBeNull();
  });

  it("สมาชิกและแอดมินที่ไม่ใช่เจ้าของไม่เห็นปุ่ม กดผ่าน API ก็ไม่ได้ · คนนอกไม่รู้อะไรเลย", async () => {
    const [a, b, c, out] = await users(4);
    const s = await server([a, b, c]);
    await run("UPDATE members SET role = 'admin' WHERE server_id = ? AND user_id = ?", s, b);
    for (const x of [b, c]) {
      expect(await toGroupOffer(ctxOf(x), s)).toBeNull();
      await expect(serverToGroup(ctxOf(x), s)).rejects.toEqual(code("forbidden"));
    }
    await expect(toGroupOffer(ctxOf(out), s)).rejects.toEqual(code("not_a_member"));
    await expect(serverToGroup(ctxOf(out), s)).rejects.toEqual(code("not_a_member"));
    await noGroup(s);
  });
});

describe("เปลี่ยนเป็นกลุ่ม", () => {
  it("ได้กลุ่มชื่อเดิม สมาชิกเดิม · ห้องเดิมอยู่ครบ · ทุกคนเห็นลิงก์ · ออกได้ตามปกติ และไม่ถูกชวนซ้ำ", async () => {
    const [a, b, c] = await users(3);
    const s = await server([a, b, c]);
    const g = await serverToGroup(ctxOf(a), s);
    expect(await members(g)).toEqual([a, b, c].sort());
    expect((await listChats(ctxOf(c))).find((r) => r.room === `dm:${g}`)).toMatchObject({ kind: "group", title: "แก๊งเดิม" });
    expect((await D.groupMembers(ctxOf(b), g)).creator).toBe(a);
    for (const x of [a, b, c]) expect(await toGroupOffer(ctxOf(x), s)).toEqual({ kind: "open", room: `dm:${g}` });
    expect(await n("SELECT count(*) AS n FROM members WHERE server_id = ?", s)).toBe(3);
    expect(await n("SELECT count(*) AS n FROM channels WHERE server_id = ?", s)).toBe(2);
    // ออกแล้ว: ไม่เห็นลิงก์ ไม่ถูกดึงกลับ · เจ้าของออกแล้วก็กดสร้างใหม่ทับไม่ได้
    await D.leaveGroupDm(ctxOf(c), g);
    expect(await toGroupOffer(ctxOf(c), s)).toBeNull();
    expect(await serverToGroup(ctxOf(a), s)).toBe(g);
    expect(await members(g)).toEqual([a, b].sort());
    await D.leaveGroupDm(ctxOf(a), g);
    expect(await toGroupOffer(ctxOf(a), s)).toBeNull();
    await expect(serverToGroup(ctxOf(a), s)).rejects.toEqual(code("not_found"));
  });

  it("10 คนได้ครบ · 1, 2 และ 11 คน = ไม่สร้าง", async () => {
    const p = await users(11);
    expect(await members(await serverToGroup(ctxOf(p[0]), await server(p.slice(0, 10))))).toHaveLength(10);
    for (const k of [1, 2, 11]) {
      const s = await server(p.slice(0, k));
      await expect(serverToGroup(ctxOf(p[0]), s)).rejects.toEqual(code("group_size_invalid"));
      await noGroup(s);
    }
  });

  it("กดพร้อมกัน 2 ครั้ง (ผ่าน API จริง) = กลุ่มเดียว id เดียว", async () => {
    const [a, b, c] = await users(3);
    const s = await server([a, b, c]);
    const ses = await createSession(ctxOf(a), a);
    const press = () => SELF.fetch(`https://example.com/api/servers/${s}/to-group`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${ses.token}`, "x-csrf-token": ses.csrf, Origin: "https://example.com" } });
    const r = await Promise.all([press(), press()]);
    expect(r.map((x) => x.status)).toEqual([200, 200]);
    const ids = await Promise.all(r.map((x) => x.json<{ id: string }>()));
    expect(ids[0].id).toBe(ids[1].id);
    expect(await n("SELECT count(*) AS n FROM dm_threads WHERE created_by = ?", a)).toBe(1);
    expect(await members(ids[0].id)).toHaveLength(3);
  });

  it("คำขอที่ตรวจผ่านไปแล้วทั้งคู่ก่อนเขียน: id ซ้ำ = เขียนได้ครั้งเดียว ไม่มีสมาชิกซ้ำหรือค้าง", async () => {
    const [a, b, c] = await users(3);
    const id = await groupIdOf(await server([a, b, c]));
    const r = await Promise.allSettled([D.createGroupDm(ctxOf(a), [b, c], "x", id), D.createGroupDm(ctxOf(a), [b, c], "x", id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await members(id)).toHaveLength(3);
  });

  it("คนที่ถูกแบนไม่ถูกเพิ่ม และไม่ถูกนับ", async () => {
    const [a, b, c, bad] = await users(4);
    const s = await server([a, b, c, bad]);
    await run("INSERT INTO server_bans (server_id, user_id, created_at) VALUES (?, ?, 0)", s, bad);
    expect(await members(await serverToGroup(ctxOf(a), s))).toEqual([a, b, c].sort());
    const s2 = await server([a, b, bad]);
    await run("INSERT INTO server_bans (server_id, user_id, created_at) VALUES (?, ?, 0)", s2, bad);
    expect(await toGroupOffer(ctxOf(a), s2)).toEqual({ kind: "dm", peer: b });
  });
});

describe("มีคนที่เพิ่มไม่ได้ = ไม่สร้าง และตอบเหมือนกันทุกเหตุผล", () => {
  it("บล็อกเจ้าของ · สมาชิกบล็อกกันเอง · บัญชีถูกระงับ · รอผู้ปกครองยินยอม", async () => {
    const [a, b, c] = await users(3);
    const owner = await server([a, b, c]);
    await blockUser(ctxOf(b), a);
    await expect(serverToGroup(ctxOf(a), owner)).rejects.toEqual(BLOCKED);
    await noGroup(owner);

    const [d, e, f] = await users(3);
    const pair = await server([d, e, f]);
    await blockUser(ctxOf(e), f);
    await expect(serverToGroup(ctxOf(d), pair)).rejects.toEqual(BLOCKED);
    await noGroup(pair);

    const [g, h, i] = await users(3);
    const susp = await server([g, h, i]);
    await befriend(g, i); // เป็นเพื่อนกันก็ไม่ช่วย
    await run("UPDATE profiles SET suspended_at = 1 WHERE id = ?", i);
    await expect(serverToGroup(ctxOf(g), susp)).rejects.toEqual(BLOCKED);
    await noGroup(susp);

    const waiting = await mkUser({ birth: birthForAge(15), zone: "th" });
    await befriend(g, waiting);
    const consent = await server([g, h, waiting]);
    await expect(serverToGroup(ctxOf(g), consent)).rejects.toEqual(BLOCKED);
    await noGroup(consent);
  });

  it("ผู้เยาว์: ไม่รู้จักเจ้าของ · รู้จักเจ้าของแต่ไม่รู้จักสมาชิกอื่น = ไม่ได้ · ทุกคู่ของผู้เยาว์เป็นเพื่อนกัน = ได้", async () => {
    const [a, b] = await users(2);
    const [k1, k2] = [await teen(), await teen()];
    const s = await server([a, b, k1, k2]);
    await expect(serverToGroup(ctxOf(a), s)).rejects.toEqual(BLOCKED);
    await befriend(a, k1);
    await befriend(a, k2);
    await befriend(b, k1);
    await befriend(b, k2);
    await expect(serverToGroup(ctxOf(a), s)).rejects.toEqual(BLOCKED); // ผู้เยาว์ 2 คนไม่รู้จักกัน
    await noGroup(s);
    await befriend(k1, k2);
    expect(await members(await serverToGroup(ctxOf(a), s))).toHaveLength(4);
  });

  it("ไม่รู้อายุ = ถือเป็นผู้เยาว์ · คำตอบ API ไม่มีชื่อ อายุ หรือเหตุผล", async () => {
    const [a, b, c] = await users(3);
    await run("UPDATE profiles SET birth_date = NULL WHERE id = ?", c);
    const s = await server([a, b, c]);
    const ses = await createSession(ctxOf(a), a);
    const r = await SELF.fetch(`https://example.com/api/servers/${s}/to-group`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${ses.token}`, "x-csrf-token": ses.csrf, Origin: "https://example.com" } });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "to_group_blocked" });
    await noGroup(s);
  });

  it("เพดานสร้างกลุ่มต่อวันเดิมยังใช้", async () => {
    const [a, b, c] = await users(3);
    for (let i = 0; i < 10; i++) await run("INSERT INTO dm_threads (id, is_group, created_by, created_at) VALUES (?, 1, ?, ?)", crypto.randomUUID(), a, Date.now());
    await expect(serverToGroup(ctxOf(a), await server([a, b, c]))).rejects.toEqual(code("daily_limit"));
  });
});
