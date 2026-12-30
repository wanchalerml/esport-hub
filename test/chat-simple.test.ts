/** #chat-simple (issue #247): เลิกเซิร์ฟเวอร์ · เกม · ชวนเข้าตี้ — ปิดที่ API จริง · ห้องเดิมใช้ต่อได้ · โพสต์ตี้เก่าไม่แสดงการ์ด · ข้อความหน้าจอ 6 ภาษา */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { GUIDE_TOPICS } from "../src/guide/topics";
import * as en from "../src/i18n/locales/en";
import * as ko from "../src/i18n/locales/ko";
import * as lo from "../src/i18n/locales/lo";
import * as th from "../src/i18n/locales/th";
import * as vi from "../src/i18n/locales/vi";
import * as zh from "../src/i18n/locales/zh-Hans";
import { APP_NAME } from "../src/lib/logo";
import { SHARE_SITES } from "../src/lib/share";
import { ageCutoff, ageOn } from "../src/server/authz";
import { createSession } from "../src/server/auth/session";
import type { Ctx } from "../src/server/ctx";
import { listChats } from "../src/server/services/chats";
import { deleteAccount } from "../src/server/services/consent";
import { addGroupMembers } from "../src/server/services/dm";
import { createPost, deletePost, listPosts } from "../src/server/services/posts";
import { exportMyData } from "../src/server/services/privacy";
import { reviewQueue, submitReport } from "../src/server/services/reports";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const DICTS = { th, en, "zh-Hans": zh, ko, lo, vi };
const ORIGIN = "https://example.com";
const on = (uid: string): Ctx => ((c) => ({ ...c, env: { ...c.env, TIMELINE_ENABLED: "1" } }))(ctxOf(uid));
const http = async (uid: string, method: string, path: string, body?: unknown) => {
  const s = await createSession(ctxOf(uid), uid);
  return SELF.fetch(`${ORIGIN}${path}`, { method, headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN }, ...(body ? { body: JSON.stringify(body) } : {}) });
};
const befriend = (a: string, b: string) => env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (min(?1, ?2), max(?1, ?2), 0)").bind(a, b).run();
const count = (t: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<number>("n");

/** โพสต์ชวนเข้าตี้ที่มีอยู่ก่อนปิด + กลุ่มแชทของมัน (แถวแบบที่ระบบเดิมเขียน) */
async function oldParty(host: string, kind: "game" | "meet", body: string, joined: string[]) {
  const id = crypto.randomUUID();
  const th = crypto.randomUUID();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO posts (id, author_id, body, audience, created_at) VALUES (?, ?, ?, 'friends', ?)").bind(id, host, body, now),
    env.DB.prepare("INSERT INTO post_parties (post_id, kind, topic, starts_at, slots, thread_id) VALUES (?, ?, 'หัวข้อที่ชวน', ?, 5, ?)").bind(id, kind, now, th),
    env.DB.prepare("INSERT INTO dm_threads (id, is_group, name, created_by, created_at) VALUES (?, 1, 'หัวข้อที่ชวน', ?, ?)").bind(th, host, now),
    ...[host, ...joined].map((u) => env.DB.prepare("INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, ?)").bind(th, u, now)),
  ]);
  return { id, th };
}

describe("ปิดที่ API ไม่ใช่ซ่อนปุ่ม", () => {
  it("สร้าง/ค้นหา/เข้าร่วมเซิร์ฟเวอร์ · ลิงก์เชิญ · เกม · หาทีม · ตี้ = 410 ทุกทาง และไม่มีแถวใหม่", async () => {
    const owner = await mkUser();
    const u = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Old one", country_zone: "th", is_discoverable: true });
    const invite = await S.createInvite(ctxOf(owner), server);
    const { id: post } = await oldParty(owner, "game", "x", []);
    await befriend(owner, u);
    const TABLES = ["servers", "members", "invites", "lfg_posts", "dm_threads"];
    const before = await Promise.all(TABLES.map(count));
    const id = crypto.randomUUID();
    for (const [uid, m, p, b] of [
      [u, "POST", "/api/servers", { name: "New one", country_zone: "th" }],
      [u, "GET", "/api/discover"],
      [u, "POST", `/api/servers/${server}/join`, {}],
      [owner, "POST", `/api/servers/${server}/invites`, {}],
      [u, "GET", `/api/invites/${invite}`],
      [u, "POST", `/api/invites/${invite}/join`, {}],
      [u, "POST", "/api/lfg", { game_id: "g-valorant", zone: "th" }],
      [u, "POST", `/api/lfg/${id}/join`, {}],
      [u, "POST", `/api/lfg/${id}/group`, {}],
      [u, "POST", "/api/games/valorant/join-group", { zone: "th" }],
      [u, "PUT", "/api/me/playing", { game_id: "g-valorant" }],
      [u, "PUT", "/api/me/favorites", { game_ids: ["g-valorant"] }],
      [u, "PUT", "/api/me/game-handles/g-valorant", { handle: "x", visibility: "friends" }],
      [u, "POST", `/api/posts/${post}/join`, {}],
      [owner, "POST", `/api/posts/${post}/close`, {}],
    ] as [string, string, string, unknown?][]) {
      const r = await http(uid, m, p, b);
      expect(r.status, `${m} ${p}`).toBe(410);
      expect(await r.json()).toEqual({ error: "feature_closed" });
    }
    expect(await Promise.all(TABLES.map(count))).toEqual(before);
  });

  it("เซิร์ฟเวอร์เดิม: สมาชิกเห็นในรายการแชท อ่านและส่งได้ ออกได้ · คนนอกยังเข้าไม่ได้", async () => {
    const [owner, m, out] = await Promise.all([mkUser(), mkUser(), mkUser()]);
    const server = await S.createServer(ctxOf(owner), { name: "Old room", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(m), server);
    const room = (await listChats(ctxOf(m))).find((c) => c.title === "Old room")!.room;
    const path = `/api/rooms/${encodeURIComponent(room)}/messages`;
    expect((await http(m, "POST", path, { content: "ยังคุยได้", nonce: crypto.randomUUID() })).status).toBe(201);
    expect(JSON.stringify(await (await http(owner, "GET", path)).json())).toContain("ยังคุยได้");
    expect((await http(out, "GET", path)).status).toBe(403);
    expect((await http(m, "POST", `/api/servers/${server}/leave`, {})).status).toBe(200);
    expect((await listChats(ctxOf(m))).some((c) => c.room === room)).toBe(false);
  });
});

describe("ไทม์ไลน์อย่างเดียว", () => {
  it("โพสต์ที่มี party ถูกปฏิเสธ 410 ไม่บันทึก · โพสต์ปกติยังได้", async () => {
    const u = await mkUser();
    await expect(createPost(on(u), { id: crypto.randomUUID(), body: "มาเล่นกัน", audience: "friends", party: { kind: "game", topic: "x", slots: 5 } } as never)).rejects.toMatchObject({ code: "feature_closed", status: 410 });
    expect((await listPosts(on(u), { mine: true })).posts).toEqual([]);
    const { id } = await createPost(on(u), { id: crypto.randomUUID(), body: "วันนี้อากาศดี", audience: "friends" });
    expect((await listPosts(on(u))).posts.map((p) => p.id)).toEqual([id]);
  });

  it("โพสต์ตี้เก่า: เหลือข้อความ ไม่มีข้อมูลตี้ · ไม่มีข้อความ = เพื่อนไม่เห็น เจ้าของเห็นใน 'โพสต์ของฉัน' และลบได้ · กลุ่มแชทอยู่ต่อ", async () => {
    const [host, f] = await Promise.all([mkUser(), mkUser()]);
    await befriend(host, f);
    const text = await oldParty(host, "game", "คืนนี้ว่างไหม", [f]);
    const empty = await oldParty(host, "game", "", [f]);
    const feed = (await listPosts(on(f))).posts;
    expect(feed.map((p) => p.id)).toEqual([text.id]);
    expect(JSON.stringify(feed)).not.toMatch(/party|หัวข้อที่ชวน/);
    expect((await listPosts(on(host))).posts.map((p) => p.id)).toEqual([text.id]);
    const mine = async () => (await listPosts(on(host), { mine: true })).posts.map((p) => p.id).sort();
    expect(await mine()).toEqual([text.id, empty.id].sort());
    await deletePost(on(host), empty.id);
    expect(await mine()).toEqual([text.id]);
    const rooms = (await listChats(ctxOf(f))).map((c) => c.room);
    for (const t of [text.th, empty.th]) expect(rooms).toContain(`dm:${t}`);
  });

  it("ผู้เยาว์: โพสต์นัดเจอตัวจริงเดิมยังมองไม่เห็น รายงานไม่ได้ · เพิ่มเข้ากลุ่มนัดเจอไม่ได้", async () => {
    const [host, adult, unknown] = await Promise.all([mkUser(), mkUser(), mkUser()]);
    const teen = await mkUser({ birth: birthForAge(15) });
    await env.DB.prepare("UPDATE profiles SET parental_consent = 'granted' WHERE id = ?").bind(teen).run();
    await env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(unknown).run();
    for (const x of [adult, unknown, teen]) await befriend(host, x);
    for (const x of [unknown, teen]) await befriend(adult, x); // เป็นเพื่อนกับทุกคนแล้วก็ยังเข้าไม่ได้
    const { id, th } = await oldParty(host, "meet", "ไปดูหนังกัน", [adult]);
    expect((await listPosts(on(adult))).posts.map((p) => p.id)).toEqual([id]);
    for (const x of [unknown, teen]) {
      expect((await listPosts(on(x))).posts).toEqual([]);
      await expect(submitReport(on(x), { target_type: "post", target_id: id, reason: "spam" } as never)).rejects.toThrow("target_not_visible");
      await expect(addGroupMembers(on(host), th, [x])).rejects.toThrow("dm_not_allowed");
    }
  });

  it("เส้นแบ่งอายุใน SQL ตรงกับ ageOn ทุกวันรอบวันเกิด (รวม 29 ก.พ.)", () => {
    for (const now of ["2028-02-28", "2028-02-29", "2028-03-01", "2027-02-28", "2027-03-01", "2026-12-31"].map((d) => Date.parse(`${d}T12:00:00Z`)))
      for (let k = -3; k <= 3; k++) {
        const t = new Date(now);
        const b = new Date(Date.UTC(t.getUTCFullYear() - 18, t.getUTCMonth(), t.getUTCDate() + k)).toISOString().slice(0, 10);
        expect(b <= ageCutoff(18, now), `${b} @ ${now}`).toBe(ageOn(b, now) >= 18);
      }
  });

  it("ข้อมูลเดิมไม่หาย: รายงานและส่งออกยังมีเรื่องที่ชวน · ลบบัญชีคนชวน = โพสต์หาย กลุ่มอยู่", async () => {
    const [host, a, admin] = await Promise.all([mkUser(), mkUser(), mkUser({ admin: true })]);
    await befriend(host, a);
    const { id, th } = await oldParty(host, "game", "x", [a]);
    const rid = await submitReport(on(a), { target_type: "post", target_id: id, reason: "spam" } as never);
    expect(JSON.parse((await reviewQueue(on(admin))).find((r) => r.id === rid)!.snapshot!)).toMatchObject({ post: { party_topic: "หัวข้อที่ชวน" } });
    expect(await exportMyData(on(host))).toMatchObject({ timeline_posts: [{ party_kind: "game", party_topic: "หัวข้อที่ชวน", party_slots: 5 }] });
    await deleteAccount(ctxOf(host), host);
    expect(await env.DB.prepare("SELECT 1 FROM post_parties WHERE post_id = ?").bind(id).first()).toBeNull();
    expect((await env.DB.prepare("SELECT user_id FROM dm_members WHERE thread_id = ?").bind(th).all()).results).toEqual([{ user_id: a }]);
  });
});

describe("ข้อความหน้าจอ 6 ภาษา", () => {
  // คีย์ที่ยังพูดถึงเกมได้: กิลด์ Lumivara (ยังไม่แตะ)
  const OK = /^u\.(guild|safetyErrors\.link_used$)/;
  const BAD = /ตี้|เกม|\bgam(e|er|es|ers|ing)\b|party|\bLFG\b|discover|遊戲|游戏|组队|开黑|게임|파티|ເກມ|ປາຕີ້|ຕັ້ງທີມ|\btổ đội\b|chơi game|\bgame\b/i;
  const walk = (v: unknown, p: string, out: [string, string][]) => {
    if (typeof v === "string") out.push([p, v]);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`, out);
    return out;
  };
  it("ไม่มีคำว่าตี้ เกม หาทีม ค้นหาเซิร์ฟเวอร์", () => {
    for (const [l, d] of Object.entries(DICTS)) {
      const hits = [...walk(d.t, "t", []), ...walk(d.u, "u", [])].filter(([k, v]) => !OK.test(k) && BAD.test(v)).map(([k, v]) => `${l} ${k}: ${v}`);
      expect(hits).toEqual([]);
    }
  });
  it("#one-app: ไม่มีคำว่า Super App · ชื่อบริการยังเป็น AaiixZ Chat", () => {
    for (const [l, d] of Object.entries(DICTS)) {
      expect([...walk(d.t, "t", []), ...walk(d.u, "u", [])].filter(([, v]) => /super\s*-?\s*app/i.test(v)).map(([k, v]) => `${l} ${k}: ${v}`)).toEqual([]);
      expect(d.u.shareBlocked).toMatch(/AaiixZ/);
    }
    expect(SHARE_SITES["https://app.aaiixz.com"]).toBe("AaiixZ");
    expect(APP_NAME).toBe("AaiixZ Chat");
  });
  it("คำแนะนำแอป = แชท โทร ไทม์ไลน์ · คู่มือไม่มีหัวข้อเซิร์ฟเวอร์/เกม", () => {
    expect(DICTS.th.t.tagline).toBe("แชท โทร และไทม์ไลน์กับเพื่อน");
    for (const d of Object.values(DICTS)) expect(d.t.manifestDescription).toBe(d.t.tagline);
    expect(GUIDE_TOPICS.map((t) => t.id)).not.toEqual(expect.arrayContaining(["server"]));
    expect(GUIDE_TOPICS.map((t) => t.id)).not.toEqual(expect.arrayContaining(["games"]));
  });
});
