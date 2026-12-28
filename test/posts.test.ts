/** #timeline T1 (issue #213): ใครเห็นโพสต์ · ฟีด · ลบ · รายงาน · ลบบัญชี · ส่งออก · เพดาน · จำนวนแถว D1 ที่ฟีดอ่าน */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { canSeePost } from "../src/server/authz";
import type { Ctx } from "../src/server/ctx";
import { resetSafetyCache } from "../src/server/safety/filter";
import { runScheduled } from "../src/server/scheduled";
import { blockUser } from "../src/server/services/blocks";
import { deleteAccount } from "../src/server/services/consent";
import { unfriend } from "../src/server/services/friends";
import { adminHidePost, createPost, deletePost, listPosts, type Audience } from "../src/server/services/posts";
import { exportMyData } from "../src/server/services/privacy";
import { reviewQueue, submitReport } from "../src/server/services/reports";
import { ctxOf, mkUser } from "./helpers";

const DAY = 86400_000;
const on = (uid: string | null, now?: number, db: D1Database = env.DB): Ctx => {
  const c = ctxOf(uid);
  return { ...c, db, env: { ...c.env, TIMELINE_ENABLED: "1" }, ...(now ? { now: () => now } : {}) };
};
const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);
const befriend = (a: string, b: string) => env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(...pair(a, b)).run();
const post = async (uid: string, body = "สวัสดี", audience: Audience = "friends", people: string[] = [], now?: number) =>
  (await createPost(on(uid, now), { id: crypto.randomUUID(), body, audience, people })).id;
const feed = async (uid: string, now?: number) => (await listPosts(on(uid, now))).posts.map((p) => p.id);

describe("ใครเห็นโพสต์", () => {
  it("กลุ่มผู้ชม 4 แบบ × เพื่อน/เพื่อนที่เลือก/คนนอก/เจ้าของ — ฟีดกับ canSeePost ตรงกัน", async () => {
    const [me, f1, f2, out] = await Promise.all([mkUser(), mkUser(), mkUser(), mkUser()]);
    await befriend(me, f1);
    await befriend(me, f2);
    const ids = { friends: await post(me), only: await post(me, "x", "only", [f1]), except: await post(me, "x", "except", [f1]), me: await post(me, "x", "me") };
    const want: Record<string, (keyof typeof ids)[]> = { [me]: ["friends", "only", "except", "me"], [f1]: ["friends", "only"], [f2]: ["friends", "except"], [out]: [] };
    for (const [viewer, keys] of Object.entries(want)) {
      expect((await feed(viewer)).sort()).toEqual(keys.map((k) => ids[k]).sort());
      for (const [k, id] of Object.entries(ids)) expect(await canSeePost(env.DB, viewer, id), `${k}`).toBe(keys.includes(k as never));
    }
  });

  it("คนอื่นไม่รู้ว่าโพสต์จำกัดผู้ชม · ไม่มีวันเกิด/อีเมลในคำตอบ", async () => {
    const [me, f] = await Promise.all([mkUser(), mkUser()]);
    await befriend(me, f);
    await post(me, "ลับ", "only", [f]);
    const theirs = await listPosts(on(f));
    expect(theirs.posts[0]).not.toHaveProperty("audience");
    expect(JSON.stringify(theirs)).not.toMatch(/birth|email|audience|people/);
    expect((await listPosts(on(me))).posts[0].audience).toBe("only");
  });

  it("เลิกเป็นเพื่อน · บล็อก (สองทาง) · ผู้เขียนถูกระงับ/รอผู้ปกครอง = หายทันที", async () => {
    const [me, a, b, c] = await Promise.all([mkUser(), mkUser(), mkUser(), mkUser()]);
    for (const x of [a, b, c]) await befriend(me, x);
    const pa = await post(a), pb = await post(b), pc = await post(c), mine = await post(me);
    expect((await feed(me)).length).toBe(4);
    await unfriend(on(me), a);
    expect(await feed(me)).not.toContain(pa);
    expect(await feed(a)).not.toContain(mine);
    await blockUser(on(b), me);
    // เป็นเพื่อนกันค้างในตารางแต่ถูกบล็อก (กันพลาดแม้แถวเพื่อนยังอยู่)
    await befriend(me, b);
    expect(await feed(me)).not.toContain(pb);
    expect(await feed(b)).not.toContain(mine);
    await env.DB.prepare("UPDATE profiles SET parental_consent = 'required' WHERE id = ?").bind(c).run();
    expect(await feed(me)).not.toContain(pc);
    await env.DB.prepare("UPDATE profiles SET parental_consent = 'granted', suspended_at = 1 WHERE id = ?").bind(c).run();
    expect(await feed(me)).toEqual([mine]);
    await expect(feed(c)).rejects.toThrow();
  });
});

describe("โพสต์/ลบ", () => {
  it("เลือกได้เฉพาะเพื่อน · ข้อความว่าง/ยาวเกิน/ผู้ชมแปลก = ปฏิเสธ · ส่งซ้ำ id เดิม = โพสต์เดียว · id ของคนอื่นใช้ไม่ได้", async () => {
    const [me, f, out] = await Promise.all([mkUser(), mkUser(), mkUser()]);
    await befriend(me, f);
    await expect(post(me, "x", "only", [f, out])).rejects.toThrow("invalid_people");
    await expect(post(me, "x", "only", [])).rejects.toThrow("invalid_people");
    await expect(post(me, "x", "except", [me])).rejects.toThrow("invalid_people");
    await expect(post(me, " \n ")).rejects.toThrow("empty_message");
    await expect(post(me, "ก".repeat(2001))).rejects.toThrow("content_too_long");
    await expect(post(me, "x", "public" as never)).rejects.toThrow("invalid_audience");
    const id = crypto.randomUUID();
    await Promise.all([1, 2, 3].map(() => createPost(on(me), { id, body: "ครั้งเดียว", audience: "friends" })));
    expect(await feed(me)).toEqual([id]);
    await expect(createPost(on(f), { id, body: "แย่ง", audience: "friends" })).rejects.toThrow("invalid_id");
    await expect(createPost(on(me), { id: "abc", body: "x", audience: "friends" })).rejects.toThrow("invalid_id");
  });

  it("โดเมนอันตราย = ปฏิเสธ · 20 โพสต์/วัน นับที่ลบแล้วด้วย · ผ่าน 24 ชม. โพสต์ได้อีก", async () => {
    const me = await mkUser();
    await env.DB.prepare("INSERT OR IGNORE INTO blocked_domains (domain, created_at) VALUES ('bad-timeline.test', 0)").run();
    resetSafetyCache();
    await expect(post(me, "ดู https://bad-timeline.test/a")).rejects.toThrow("blocked_link");
    const t = Date.now();
    for (let i = 0; i < 20; i++) await post(me, `p${i}`, "friends", [], t + i);
    await deletePost(on(me, t + 30), (await feed(me, t + 30))[0]);
    await expect(post(me, "เกิน", "friends", [], t + 40)).rejects.toMatchObject({ code: "daily_limit", status: 429 });
    await post(me, "วันใหม่", "friends", [], t + DAY + 60);
  });

  it("ลบได้เฉพาะของตัวเอง · หายทันทีทุกคน · cron ลบแถวจริงเมื่อครบ 7 วัน (ไม่ครบ = ยังอยู่)", async () => {
    const [me, f] = await Promise.all([mkUser(), mkUser()]);
    await befriend(me, f);
    const old = await post(me, "เก่า", "only", [f]), fresh = await post(me), keep = await post(me);
    await expect(deletePost(on(f), old)).rejects.toThrow("not_found");
    await deletePost(on(me, Date.now() - 7 * DAY - 1000), old);
    await deletePost(on(me), fresh);
    expect(await feed(f)).toEqual([keep]);
    expect(await feed(me)).toEqual([keep]);
    await runScheduled(env as never);
    const left = await env.DB.prepare("SELECT id FROM posts WHERE author_id = ?").bind(me).all<{ id: string }>();
    expect(left.results.map((x) => x.id).sort()).toEqual([fresh, keep].sort());
    expect(await env.DB.prepare("SELECT 1 FROM post_people WHERE post_id = ?").bind(old).first()).toBeNull();
  });

  it("รายงาน = รายงานผู้ใช้ + สำเนา (อยู่ต่อแม้เจ้าของลบ) · มองไม่เห็น = รายงานไม่ได้ · แอดมินซ่อนได้ คนทั่วไปไม่ได้", async () => {
    const [me, f, out, admin] = await Promise.all([mkUser(), mkUser(), mkUser(), mkUser({ admin: true })]);
    await befriend(me, f);
    const id = await post(me, "ข้อความไม่ดี");
    const rep = (uid: string) => submitReport(on(uid), { target_type: "post", target_id: id, reason: "harassment" } as never);
    await expect(rep(out)).rejects.toThrow("target_not_visible");
    const rid = await rep(f);
    await expect(adminHidePost(on(f), id)).rejects.toThrow();
    await adminHidePost(ctxOf(admin), id); // ใช้ได้แม้ปิดสวิตช์
    expect(await feed(me)).toEqual([]);
    const row = (await reviewQueue(on(admin))).find((r) => r.id === rid)!;
    expect(row).toMatchObject({ target_type: "user", target_id: me });
    expect(JSON.parse(row.snapshot!)).toMatchObject({ post: { id, body: "ข้อความไม่ดี", author_id: me } });
  });

  it("ส่งออกข้อมูลมีโพสต์ของเรา (ไม่มีไอดีเพื่อนที่เลือก) · ลบบัญชี = โพสต์หาย", async () => {
    const [me, f] = await Promise.all([mkUser(), mkUser()]);
    await befriend(me, f);
    await post(me, "ของฉัน", "only", [f]);
    const out = (await exportMyData(on(me))) as unknown as { timeline_posts: { body: string; people_count: number }[] };
    expect(out.timeline_posts).toMatchObject([{ body: "ของฉัน", audience: "only", people_count: 1 }]);
    expect(JSON.stringify(out.timeline_posts)).not.toContain(f);
    await deleteAccount(ctxOf(me), me);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM posts WHERE author_id = ?").bind(me).first("n")).toBe(0);
    expect(await feed(f)).toEqual([]);
  });
});

describe("สวิตช์", () => {
  it("TIMELINE_ENABLED ไม่ใช่ 1 = 404 ทุกทาง (service + API)", async () => {
    const me = await mkUser();
    for (const f of [() => listPosts(ctxOf(me)), () => deletePost(ctxOf(me), "x"), () => createPost(ctxOf(me), {})]) await expect(f()).rejects.toMatchObject({ status: 404 });
    await expect(submitReport(ctxOf(me), { target_type: "post", target_id: "x", reason: "spam" } as never)).rejects.toMatchObject({ status: 404 });
    expect((await SELF.fetch("https://example.com/chat/api/posts")).status).toBe(404);
  });
});

describe("ฟีดเรียงเวลา + แบ่งหน้า + แถวที่อ่าน", () => {
  /** นับ rows_read ของทุกคำสั่งที่ service ยิง */
  function metered() {
    const m = { rows: 0 };
    const wrap = (st: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(st, {
        get(t, k) {
          if (k === "bind") return (...a: unknown[]) => wrap(t.bind(...a));
          if (k === "all" || k === "run") return async () => {
            const r = await t.all();
            m.rows += r.meta.rows_read;
            return r;
          };
          if (k === "first") return async (c?: string) => {
            const r = await t.all<Record<string, unknown>>();
            m.rows += r.meta.rows_read;
            const row = r.results[0] ?? null;
            return c && row ? row[c] : row;
          };
          return Reflect.get(t, k);
        },
      });
    return { m, db: { prepare: (q: string) => wrap(env.DB.prepare(q)) } as unknown as D1Database };
  }
  async function crowd(friends: number, perFriend: number, now: number, hidden = 0) {
    const me = await mkUser();
    const who = Array.from({ length: friends }, () => crypto.randomUUID());
    const rows = who.flatMap((id, i) => Array.from({ length: perFriend }, (_, k) => ({ id: crypto.randomUUID(), a: id, t: now - Math.floor(((k + i / friends) / perFriend) * 29.9 * DAY) - 1000, h: (i * perFriend + k) % 100 < hidden ? 1 : 0 })));
    const chunks = <T,>(x: T[], n = 2000) => Array.from({ length: Math.ceil(x.length / n) }, (_, i) => JSON.stringify(x.slice(i * n, (i + 1) * n)));
    const W = JSON.stringify(who);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, email, email_verified, created_at) SELECT value, value || '@x.test', 1, 0 FROM json_each(?)").bind(W),
      env.DB.prepare("INSERT INTO profiles (id, username, display_name, onboarded_at, created_at, updated_at, parental_consent) SELECT value, 'c' || substr(replace(value, '-', ''), 1, 14), 'F', 1, 0, 0, 'not_required' FROM json_each(?)").bind(W),
      env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) SELECT min(value, ?2), max(value, ?2), 0 FROM json_each(?1)").bind(W, me),
      ...chunks(rows).map((r) =>
        env.DB.prepare("INSERT INTO posts (id, author_id, body, audience, created_at) SELECT json_extract(value,'$.id'), json_extract(value,'$.a'), 'x', iif(json_extract(value,'$.h'), 'only', 'friends'), json_extract(value,'$.t') FROM json_each(?)").bind(r),
      ),
    ]);
    return { me, rows };
  }
  async function pages(me: string, now: number) {
    const out: { ids: string[]; rows: number }[] = [];
    let before: string | null = null;
    do {
      const { m, db } = metered();
      const r = await listPosts(on(me, now, db), { before });
      out.push({ ids: r.posts.map((p) => p.id), rows: m.rows });
      before = r.next;
    } while (before && out.length < 200);
    return out;
  }

  it("ไล่ทุกหน้าได้ครบ ไม่ซ้ำ ไม่ข้าม เรียงใหม่ก่อน (รวมเวลาเท่ากัน) · เก่ากว่า 30 วันไม่ขึ้นฟีด แต่อยู่ใน 'โพสต์ของฉัน'", async () => {
    const now = Date.now();
    const { me, rows } = await crowd(7, 9, now);
    const same = now - 9 * DAY; // ตรงขอบช่วงค้นพอดี + เวลาเดียวกัน 45 โพสต์
    const twins = Array.from({ length: 45 }, () => crypto.randomUUID());
    await env.DB.prepare("INSERT INTO posts (id, author_id, body, audience, created_at) SELECT value, ?2, 'x', 'friends', ?3 FROM json_each(?1)").bind(JSON.stringify(twins), rows[0].a, same).run();
    const old = await post(me, "นานแล้ว", "friends", [], now - 31 * DAY);
    const want = [...rows.map((r) => ({ id: r.id, t: r.t })), ...twins.map((id) => ({ id, t: same }))].sort((a, b) => b.t - a.t || (a.id < b.id ? 1 : -1)).map((x) => x.id);
    const got = await pages(me, now);
    expect(got.flatMap((p) => p.ids)).toEqual(want);
    expect(got.slice(0, -1).every((p) => p.ids.length === 20)).toBe(true);
    expect((await listPosts(on(me, now), { mine: true })).posts.map((p) => p.id)).toEqual([old]);
  });

  it("โพสต์ที่ฉันมองไม่เห็นติดกันเยอะ → ยังไล่ครบ ไม่วนไม่จบ", async () => {
    const now = Date.now();
    const { me, rows } = await crowd(10, 40, now, 90); // 90% จำกัดผู้ชมที่ไม่ใช่ฉัน
    const got = await pages(me, now);
    expect(got.flatMap((p) => p.ids).sort()).toEqual(rows.filter((r) => !r.h).map((r) => r.id).sort());
    expect(got.length).toBeLessThan(30);
  });

  it("แถว D1 ที่อ่านต่อการเปิดฟีด: 20 · 200 · 500 เพื่อน", async () => {
    const now = Date.now();
    const table: Record<string, number>[] = [];
    for (const [friends, per] of [[20, 10], [200, 10], [500, 10], [200, 0], [200, 60]] as const) {
      const { me } = await crowd(friends, per, now);
      const p = await pages(me, now);
      table.push({ friends, postsPer30Days: per, page1: p[0].rows, page2: p[1]?.rows ?? 0, worst: Math.max(...p.map((x) => x.rows)), pages: p.length });
    }
    console.log("[timeline rows]", JSON.stringify(table));
    // เพดานกันถดถอย: ต้องไม่อ่านทั้งตาราง (200 เพื่อน × 10 โพสต์ = 2,000 โพสต์)
    expect(table[1].page1).toBeLessThan(2000);
    expect(table[2].page1).toBeLessThan(5000);
  }, 60_000);
});
