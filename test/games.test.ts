/** #esport-p3: สูตรคะแนน, cron ข้อมูลภายนอก (ไม่มี key / งบ subrequest), LFG, เกมในเครือ, กิลด์ Lumivara (HMAC) */
import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { BudgetExceeded, budgetedFetch, runGamesIngest } from "../src/server/games/ingest";
import { DEFAULT_WEIGHTS, activityOf, rankGames, zoneWeights } from "../src/server/games/score";
import { runScheduled } from "../src/server/scheduled";
import { blockUser } from "../src/server/services/blocks";
import * as Games from "../src/server/services/games";
import { guildCreate, guildJoin, guildState, signLink, verifyLumivaraLink } from "../src/server/services/guild";
import * as Lfg from "../src/server/services/lfg";
import { updateMyProfile } from "../src/server/services/profiles";
import { submitReport } from "../src/server/services/reports";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
afterEach(() => vi.restoreAllMocks());

describe("สูตรคะแนน", () => {
  it("60/25/15 · ไม่มี Steam → เกลี่ยน้ำหนัก · ไม่มี Twitch เลย → ใช้ข้อมูลสมาชิกอย่างเดียว", () => {
    const r = rankGames(
      [
        { gameId: "a", activity: 100, twitchRank: 1, steamPlayers: 1000 },
        { gameId: "b", activity: 50, twitchRank: 100, steamPlayers: null },
      ],
      { zoneMembers: 10 },
    );
    expect(r[0]).toMatchObject({ gameId: "a", score: 100 });
    // b: member 0.5, twitch 1/100 → (0.6×0.5 + 0.25×0.01)/(0.85) ×100
    expect(r[1].score).toBeCloseTo(((0.6 * 0.5 + 0.25 * 0.01) / 0.85) * 100, 0);
    const onlyMembers = rankGames(
      [
        { gameId: "a", activity: 30, twitchRank: null, steamPlayers: null },
        { gameId: "b", activity: 60, twitchRank: null, steamPlayers: null },
      ],
      { zoneMembers: 10 },
    );
    expect(onlyMembers.map((x) => [x.gameId, x.score])).toEqual([
      ["b", 100],
      ["a", 50],
    ]);
  });
  it("โซนสมาชิก > 5,000 → ข้อมูลสมาชิก 80% · น้ำหนักตั้งค่าได้", () => {
    expect(zoneWeights(DEFAULT_WEIGHTS, 5001)).toEqual({ member: 0.8, twitch: expect.closeTo(0.125, 5), steam: expect.closeTo(0.075, 5) });
    expect(zoneWeights(DEFAULT_WEIGHTS, 5000).member).toBe(0.6);
    expect(activityOf({ messages: 10, joins: 1, lfg: 1, playing: 1, favorites: 1 })).toBe(10 + 5 + 10 + 20 + 5);
  });
});

describe("cron ข้อมูลภายนอก", () => {
  it("ไม่มี key → ไม่เรียก Twitch/IGDB ไม่ error (Steam ไม่ต้อง key) · อันดับยังใช้ข้อมูลสมาชิกได้", async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (i) => {
      calls.push(String(i));
      return Response.json({ response: { player_count: 1234, result: 1 } });
    });
    const rep = await runGamesIngest(env, { now: Date.now() });
    expect(rep.twitch).toBe("skipped_no_key");
    expect(rep.errors).toEqual([]);
    expect(calls.every((u) => u.startsWith("https://api.steampowered.com/"))).toBe(true);
    expect(rep.steam).toBeGreaterThan(0);
    const u = await mkUser();
    await Games.setPlaying(ctxOf(u), "g-valorant");
    const rank = await Games.zoneRanking(ctxOf(u), "th");
    expect(rank.map((r) => r.gameId)).toContain("g-valorant");
  });

  it("#chat-simple: มี key ครบ รอบ cron ก็ไม่ดึงข้อมูลเกม · ตัวดึงเดิมยังอยู่ในงบ ≤ 33", async () => {
    const counts = { total: 0 };
    const hosts: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      counts.total++;
      const u = String(input instanceof Request ? input.url : input);
      hosts.push(new URL(u).host);
      if (u.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000000 });
      if (u.startsWith("https://api.twitch.tv/helix/games/top")) {
        return Response.json({
          data: Array.from({ length: 100 }, (_, i) => ({ id: String(1000 + i), name: i === 0 ? "VALORANT" : `Game ${i}`, box_art_url: "https://x/{width}x{height}.jpg", igdb_id: String(5000 + i) })),
        });
      }
      if (u.startsWith("https://api.igdb.com/")) return Response.json([{ id: 5000, cover: { image_id: "abc" }, genres: [{ name: "Shooter" }], platforms: [{ abbreviation: "PC" }] }]);
      if (u.startsWith("https://api.steampowered.com/")) return Response.json({ response: { player_count: 999, result: 1 } });
      return Response.json({});
    });
    const keyed: Env = { ...env, TWITCH_CLIENT_ID: "cid", TWITCH_CLIENT_SECRET: "sec", CF_ANALYTICS_TOKEN: "t", CF_ACCOUNT_ID: "a" };
    // ใส่เกม Steam เพิ่มให้เกินงบ เพื่อดูว่าหยุดที่งบจริง
    await env.DB.batch(Array.from({ length: 60 }, (_, i) => env.DB.prepare("INSERT OR IGNORE INTO games (id, slug, name, name_key, steam_appid, created_at) VALUES (?, ?, ?, ?, ?, 0)").bind(`s-${i}`, `steamgame${i}`, `Steam Game ${i}`, `steamgame${i}`, 9000 + i)));
    await runScheduled(keyed);
    expect(hosts.filter((h) => /twitch|igdb|steam/.test(h))).toEqual([]);
    expect(counts.total).toBeLessThanOrEqual(14);
    counts.total = 0;
    const res = await runGamesIngest(keyed, { budget: 33 });
    expect(counts.total).toBeLessThanOrEqual(33);
    expect(res.twitch).toBe("updated");
    const v = await env.DB.prepare("SELECT g.twitch_id, g.cover_url, e.twitch_rank FROM games g JOIN game_external e ON e.game_id = g.id WHERE g.id = 'g-valorant'").first<{ twitch_id: string; cover_url: string; twitch_rank: number }>();
    expect(v).toMatchObject({ twitch_id: "1000", twitch_rank: 1 });
    expect(v!.cover_url).toContain("images.igdb.com");
    // รอบถัดไปภายในชั่วโมงเดียวกัน: ไม่ดึง Twitch ซ้ำ
    const again = await runGamesIngest(keyed, { budget: 33 });
    expect(again.twitch).toBe("fresh");
  });

  it("budgetedFetch หยุดเมื่อเกินงบ", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    const f = budgetedFetch(2);
    await f("https://a");
    await f("https://b");
    await expect(f("https://c")).rejects.toBeInstanceOf(BudgetExceeded);
  });

  it("ข้อความในห้องของเซิร์ฟเวอร์ที่ผูกเกม → นับต่อเกมต่อโซน แบบรวบเขียน 1 ครั้ง/รอบ", async () => {
    const u = await mkUser();
    const server = await S.createServer(ctxOf(u), { name: "Val TH", country_zone: "th", game_id: "g-valorant" });
    const ch = (await S.listChannels(ctxOf(u), server))[0].id;
    const room = `channel:${ch}`;
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    const before = await env.DB.prepare("SELECT coalesce(sum(messages),0) AS n FROM game_activity_daily WHERE game_id = 'g-valorant' AND zone = 'th'").first<{ n: number }>();
    for (let i = 0; i < 5; i++) await stub.sendMessage(room, u, { content: `gg ${i}` });
    await runDurableObjectAlarm(stub);
    const after = await env.DB.prepare("SELECT coalesce(sum(messages),0) AS n FROM game_activity_daily WHERE game_id = 'g-valorant' AND zone = 'th'").first<{ n: number }>();
    expect(after!.n - before!.n).toBe(5);
  });
});

describe("LFG หาทีม", () => {
  async function scene() {
    const adult = await mkUser();
    const teen = await mkUser({ birth: birthForAge(15), zone: "vn" });
    const stranger = await mkUser();
    const server = await S.createServer(ctxOf(adult), { name: "LFG srv", country_zone: "th", is_discoverable: true });
    return { adult, teen, stranger, server };
  }

  it("วัยรุ่นเห็นเฉพาะโพสต์ที่ส่ง DM ถึงได้ · โพสต์ของวัยรุ่นคนแปลกหน้าไม่เห็น", async () => {
    const { adult, teen, stranger, server } = await scene();
    const pAdult = await Lfg.createLfg(ctxOf(adult), { game_id: "g-valorant", zone: "th", rank: "Gold", language: "th", play_time: "20:00", note: "หาดูโอ" });
    const pStranger = await Lfg.createLfg(ctxOf(stranger), { game_id: "g-valorant", zone: "th" });
    const pTeen = await Lfg.createLfg(ctxOf(teen), { game_id: "g-valorant", zone: "th" });
    // teen ยังไม่อยู่เซิร์ฟเวอร์ใด → ไม่เห็นใครเลย (นอกจากตัวเอง)
    expect((await Lfg.listLfg(ctxOf(teen), "g-valorant", "th")).map((p) => p.id)).toEqual([pTeen]);
    // อยู่เซิร์ฟเวอร์เดียวกันอย่างเดียวไม่พอ (ผู้เยาว์ DM ได้เฉพาะเพื่อน · #chat-pr-sweep-review)
    await S.joinDiscoverableServer(ctxOf(teen), server);
    expect((await Lfg.listLfg(ctxOf(teen), "g-valorant", "th")).map((p) => p.id)).toEqual([pTeen]);
    await expect(Lfg.joinLfg(ctxOf(teen), pAdult)).rejects.toEqual(code("dm_not_allowed"));
    const [lo, hi] = teen < adult ? [teen, adult] : [adult, teen];
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
    const seen = (await Lfg.listLfg(ctxOf(teen), "g-valorant", "th")).map((p) => p.id);
    expect(seen).toContain(pAdult);
    expect(seen).not.toContain(pStranger);
    // ผู้ใหญ่คนแปลกหน้าไม่เห็นโพสต์วัยรุ่น และเข้าร่วมไม่ได้
    expect((await Lfg.listLfg(ctxOf(stranger), "g-valorant", "th")).map((p) => p.id)).not.toContain(pTeen);
    await expect(Lfg.joinLfg(ctxOf(stranger), pTeen)).rejects.toEqual(code("dm_not_allowed"));
    // ผู้ใหญ่เห็นโพสต์ผู้ใหญ่คนแปลกหน้าได้ แต่กดเข้าร่วม (DM) ได้เมื่ออีกฝ่ายเปิดรับเท่านั้น
    expect((await Lfg.listLfg(ctxOf(adult), "g-valorant", "th")).map((p) => p.id)).toContain(pStranger);
    await expect(Lfg.joinLfg(ctxOf(adult), pStranger)).rejects.toEqual(code("dm_not_allowed"));
    await updateMyProfile(ctxOf(stranger), { allow_stranger_dm: true });
    expect((await Lfg.joinLfg(ctxOf(adult), pStranger)).dm).toBeTruthy();
    // วัยรุ่นที่เป็นเพื่อนกันเข้าร่วมได้ → เปิด DM
    expect((await Lfg.joinLfg(ctxOf(teen), pAdult)).dm).toBeTruthy();
  });

  it("บล็อก → ไม่เห็นและเข้าร่วมไม่ได้ · รายงานโพสต์ได้ · หมดอายุแล้วหาย · กลุ่ม DM จากคนเข้าร่วม", async () => {
    const { adult, server } = await scene();
    const a = await mkUser();
    const b = await mkUser();
    await S.joinDiscoverableServer(ctxOf(a), server);
    await S.joinDiscoverableServer(ctxOf(b), server);
    const post = await Lfg.createLfg(ctxOf(adult), { game_id: "g-cs2", zone: "th", slots: 4, expires_hours: 1 });
    await blockUser(ctxOf(a), adult);
    expect((await Lfg.listLfg(ctxOf(a), "g-cs2", "th")).map((p) => p.id)).not.toContain(post);
    await expect(Lfg.joinLfg(ctxOf(a), post)).rejects.toEqual(code("not_found"));
    const rid = await submitReport(ctxOf(b), { target_type: "lfg", target_id: post, reason: "spam" });
    const rep = await env.DB.prepare("SELECT target_type, target_id, snapshot FROM reports WHERE id = ?").bind(rid).first<{ target_type: string; target_id: string; snapshot: string }>();
    expect(rep).toMatchObject({ target_type: "user", target_id: adult });
    expect(JSON.parse(rep!.snapshot).lfg.id).toBe(post);
    const c = await mkUser();
    await S.joinDiscoverableServer(ctxOf(c), server);
    await Lfg.joinLfg(ctxOf(b), post);
    await Lfg.joinLfg(ctxOf(c), post);
    expect((await Lfg.lfgGroup(ctxOf(adult), post)).dm).toBeTruthy();
    const later = makeCtx(env, b);
    later.now = () => Date.now() + 2 * 3600_000;
    expect((await Lfg.listLfg(later, "g-cs2", "th")).map((p) => p.id)).not.toContain(post);
  });
});

describe("เกมในเครือ AaiixZ", () => {
  it("ไม่บวกคะแนนอันดับแม้มีกิจกรรมมาก · แสดงแยกพร้อมลิงก์หน้าแรกเท่านั้น (วัยรุ่นไม่เห็นลิงก์ Gold)", async () => {
    const u = await mkUser();
    await env.DB.prepare("INSERT INTO game_activity_daily (day, zone, game_id, messages, lfg) VALUES (?, 'th', 'g-lumivara', 99999, 999) ON CONFLICT DO NOTHING")
      .bind(new Date().toISOString().slice(0, 10))
      .run();
    expect((await Games.zoneRanking(ctxOf(u), "th")).map((r) => r.gameId)).not.toContain("g-lumivara");
    const teen = await mkUser({ birth: birthForAge(15), zone: "vn" });
    const aff = await Games.affiliateGames(ctxOf(teen));
    const lumi = aff.find((a) => a.slug === "lumivara")!;
    expect(lumi).toMatchObject({ featured: true, home: "https://lumivaraonline.com/" });
    expect(JSON.stringify(aff)).not.toMatch(/gold|shop|topup|pay/i);
    expect(Games.affiliateHome("https://lumivaraonline.com/shop/gold?x=1")).toBe("https://lumivaraonline.com/");
    expect(Games.affiliateHome("http://lumivaraonline.com")).toBeNull();
  });
});

describe("กิลด์ Lumivara", () => {
  const SECRET = "test-link-secret";
  const lenv: Env = { ...env, LUMIVARA_LINK_SECRET: SECRET };
  async function link(role: "leader" | "member", over: Partial<{ guild: string; exp: number }> = {}) {
    // v2: มี nonce (ใช้ได้ครั้งเดียว)
    const base = { guild: over.guild ?? "G123", name: "Starfall", role, exp: over.exp ?? Math.floor(Date.now() / 1000) + 300, nonce: crypto.randomUUID().replace(/-/g, "") };
    return { ...base, sig: await signLink(SECRET, base) };
  }

  it("HMAC ถูก → ผ่าน · ลายเซ็นผิด/หมดอายุ/ไกลเกิน/ไม่ตั้ง secret → ปฏิเสธ", async () => {
    const ok = await link("member");
    await expect(verifyLumivaraLink(lenv, ok)).resolves.toMatchObject({ guild: "G123", role: "member" });
    await expect(verifyLumivaraLink(lenv, { ...ok, name: "Other" })).rejects.toEqual(code("link_invalid"));
    await expect(verifyLumivaraLink(lenv, { ...ok, sig: "0".repeat(64) })).rejects.toEqual(code("link_invalid"));
    await expect(verifyLumivaraLink(lenv, await link("member", { exp: Math.floor(Date.now() / 1000) - 1 }))).rejects.toEqual(code("link_expired"));
    await expect(verifyLumivaraLink(lenv, await link("member", { exp: Math.floor(Date.now() / 1000) + 3600 }))).rejects.toEqual(code("link_invalid"));
    await expect(verifyLumivaraLink(env, ok)).rejects.toEqual(code("link_not_configured"));
  });

  it("สมาชิกเข้าก่อนมีเซิร์ฟเวอร์ไม่ได้ · หัวกิลด์สร้างคลิกเดียว (แม่แบบ) · สมาชิกเข้าได้ · ห้องประกาศโพสต์ได้เฉพาะแอดมิน", async () => {
    const leader = await mkUser();
    const member = await mkUser();
    const mLink = await link("member", { guild: "G777" });
    const lLink = await link("leader", { guild: "G777" });
    await expect(guildJoin(makeCtx(lenv, member), mLink)).rejects.toEqual(code("guild_server_missing"));
    await expect(guildCreate(makeCtx(lenv, member), mLink)).rejects.toEqual(code("guild_leader_only"));
    const { serverId, created } = await guildCreate(makeCtx(lenv, leader), lLink);
    expect(created).toBe(true);
    expect((await guildCreate(makeCtx(lenv, leader), lLink)).created).toBe(false);
    const chans = await S.listChannels(ctxOf(leader), serverId);
    expect(chans.map((c) => c.name)).toEqual(["ประกาศ", "แชท", "หาปาร์ตี้", "ห้องเสียง"]);
    expect((await S.getServer(ctxOf(leader), serverId)).game_id).toBe("g-lumivara");
    await guildJoin(makeCtx(lenv, member), mLink);
    expect((await guildState(makeCtx(lenv, member), mLink)).isMember).toBe(true);
    const ann = `channel:${chans[0].id}`;
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(ann));
    let err = "";
    try {
      await stub.sendMessage(ann, member, { content: "hi" });
    } catch (e) {
      err = (e as Error).message;
    }
    expect(err).toContain("announcements_only");
    expect((await stub.sendMessage(ann, leader, { content: "ประกาศ" })).id).toBeTruthy();
    // ผ่าน HTTP: ลายเซ็นปลอม
    const s = await createSession(ctxOf(member), member);
    const res = await SELF.fetch(`${ORIGIN}/api/lumivara/link`, {
      method: "POST",
      headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN },
      body: JSON.stringify({ ...mLink, sig: "f".repeat(64), action: "join" }),
    });
    expect(res.status).toBe(503); // test env ไม่มี secret → ไม่ตั้งค่า (ไม่ error 500)
  });
});
