/** #esport-safety: คำหยาบ/ลิงก์ดำ, แบน/timeout/log, nonce กิลด์, บัญชีใหม่, ข้อมูลจราจร, PDPA, เบต้า, rate limit, 18+, cache /games */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession, loginWithIdentity } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { blockedHost, maskProfanity } from "../src/server/safety/filter";
import { cleanupTraffic, exportTraffic, syncSuperAdmin } from "../src/server/safety/traffic";
import { createGroupDm, leaveGroupDm, startDm } from "../src/server/services/dm";
import * as Games from "../src/server/services/games";
import { guildCreate, guildJoin, signLink } from "../src/server/services/guild";
import * as Mod from "../src/server/services/moderation";
import { deleteMyAccount, exportMyData } from "../src/server/services/privacy";
import { completeOnboarding, needsBetaCode } from "../src/server/services/profiles";
import * as Safety from "../src/server/services/safety-admin";
import * as S from "../src/server/services/servers";
import { ageAccount, birthForAge, ctxOf, mkUser } from "./helpers";
import wranglerRaw from "../wrangler.jsonc?raw";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const stub = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
async function rpcErr(fn: () => Promise<unknown>) {
  try {
    await fn();
    return "no_error";
  } catch (e) {
    return (e as Error).message;
  }
}
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
async function serverWith(...members: string[]) {
  const owner = await mkUser();
  const server = await S.createServer(ctxOf(owner), { name: "Safe srv", country_zone: "th", is_discoverable: true });
  for (const m of members) await S.joinDiscoverableServer(ctxOf(m), server);
  const ch = (await S.listChannels(ctxOf(owner), server))[0].id;
  return { owner, server, ch, room: `channel:${ch}` };
}

describe("ตัวกรองคำหยาบ + ลิงก์อันตราย", () => {
  it("แสดง *** (อังกฤษทั้งคำ / ไทยส่วนของข้อความ) · โดเมนดำรวม subdomain", () => {
    const words = [
      { word: "fuck", lang: "en" as const },
      { word: "เหี้ย", lang: "th" as const },
    ];
    expect(maskProfanity("what the FUCK man", words).text).toBe("what the *** man");
    expect(maskProfanity("ไอ้เหี้ยนี่", words).text).toBe("ไอ้***นี่");
    expect(maskProfanity("fuckingly", words).masked).toBe(false);
    expect(blockedHost("ดูนี่ https://a.grabify.link/x", ["grabify.link"])).toBe("grabify.link");
    expect(blockedHost("visit grabify.link now", ["grabify.link"])).toBe("grabify.link");
    expect(blockedHost("https://google.com", ["grabify.link"])).toBeNull();
  });

  it("ห้อง: ตัวกรองเปิด (ค่าเริ่มต้น) → *** · ปิดได้ · ลิงก์ดำส่งไม่ได้ · DM กรองเสมอ", async () => {
    const m = await mkUser();
    const { owner, server, room } = await serverWith(m);
    expect((await stub(room).sendMessage(room, m, { content: "fuck this เหี้ย" })).content).toBe("*** this ***");
    await Mod.setProfanityFilter(ctxOf(owner), server, false);
    expect((await stub(room).sendMessage(room, m, { content: "fuck" })).content).toBe("fuck");
    expect(await rpcErr(() => stub(room).sendMessage(room, m, { content: "free nitro iplogger.org/abc" }))).toContain("blocked_link");
    const dm = `dm:${await startDm(ctxOf(owner), m)}`;
    expect((await stub(dm).sendMessage(dm, owner, { content: "shit" })).content).toBe("***");
  });

  it("แอดมินระบบแก้รายการคำ/โดเมนได้ · คนทั่วไปไม่ได้", async () => {
    const admin = await mkUser({ admin: true });
    await Safety.addDomain(ctxOf(admin), "https://evil-scam.test/path");
    expect((await Safety.safetyLists(ctxOf(admin))).domains.map((d) => d.domain)).toContain("evil-scam.test");
    await expect(Safety.addWord(ctxOf(await mkUser()), "xx", "en")).rejects.toEqual(code("forbidden"));
    const m = await mkUser();
    const { room } = await serverWith(m);
    expect(await rpcErr(() => stub(room).sendMessage(room, m, { content: "go to evil-scam.test" }))).toContain("blocked_link");
  });
});

describe("แอดมินเซิร์ฟเวอร์: แบน / timeout / ลบ + log", () => {
  it("แบนแล้วเข้าใหม่ไม่ได้ทุกทาง (ลิงก์เชิญ/Discover/ลิงก์กิลด์) · ปลดแบนแล้วเข้าได้ · มี log", async () => {
    const bad = await mkUser();
    const { owner, server } = await serverWith(bad);
    const inv = await S.createInvite(ctxOf(owner), server);
    await Mod.banMember(ctxOf(owner), server, bad, "สแปม");
    expect((await S.getServer(ctxOf(bad), server)).my_role).toBeNull();
    await expect(S.joinServer(ctxOf(bad), inv)).rejects.toEqual(code("banned"));
    await expect(S.joinDiscoverableServer(ctxOf(bad), server)).rejects.toEqual(code("banned"));
    await expect(S.addMemberVerified(ctxOf(bad), server)).rejects.toEqual(code("banned"));
    await Mod.unbanMember(ctxOf(owner), server, bad);
    expect(await S.joinServer(ctxOf(bad), inv)).toBe(server);
    const log = await Mod.modLog(ctxOf(owner), server);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["ban", "unban"]));
  });

  it("admin แบน owner/admin ไม่ได้ · member สั่งแบนไม่ได้", async () => {
    const adm = await mkUser();
    const adm2 = await mkUser();
    const mem = await mkUser();
    const { owner, server } = await serverWith(adm, adm2, mem);
    await S.setMemberRole(ctxOf(owner), server, adm, "admin");
    await S.setMemberRole(ctxOf(owner), server, adm2, "admin");
    await expect(Mod.banMember(ctxOf(adm), server, owner)).rejects.toEqual(code("forbidden"));
    await expect(Mod.banMember(ctxOf(adm), server, adm2)).rejects.toEqual(code("forbidden"));
    await expect(Mod.banMember(ctxOf(mem), server, adm)).rejects.toEqual(code("forbidden"));
  });

  it("timeout → ส่ง/แก้ข้อความไม่ได้ · ยกเลิกแล้วได้ · แอดมินลบข้อความคนอื่น = log", async () => {
    const m = await mkUser();
    const { owner, server, room } = await serverWith(m);
    const msg = await stub(room).sendMessage(room, m, { content: "hi" });
    await Mod.timeoutMember(ctxOf(owner), server, m, 10, "ใจเย็น");
    expect(await rpcErr(() => stub(room).sendMessage(room, m, { content: "again" }))).toContain("timed_out");
    await Mod.timeoutMember(ctxOf(owner), server, m, 0);
    expect((await stub(room).sendMessage(room, m, { content: "ok" })).id).toBeTruthy();
    await stub(room).hideMessage(msg.id, owner, false);
    expect((await Mod.modLog(ctxOf(owner), server)).map((l) => l.action)).toEqual(expect.arrayContaining(["timeout", "untimeout", "delete_message"]));
  });
});

describe("ลิงก์กิลด์ Lumivara (0b)", () => {
  const SECRET = "nonce-secret";
  const lenv: Env = { ...env, LUMIVARA_LINK_SECRET: SECRET };
  const mk = async (role: "leader" | "member", guild: string) => {
    const base = { guild, name: "Nova", role, exp: Math.floor(Date.now() / 1000) + 300, nonce: crypto.randomUUID().replace(/-/g, "") };
    return { ...base, sig: await signLink(SECRET, base) };
  };
  it("nonce ใช้ได้ครั้งเดียว (ส่งต่อลิงก์ให้คนอื่นใช้ซ้ำไม่ได้) · สมาชิกที่ถูกแบนเข้าผ่านลิงก์ไม่ได้", async () => {
    const leader = await mkUser();
    const a = await mkUser();
    const b = await mkUser();
    const { serverId } = await guildCreate(makeCtx(lenv, leader), await mk("leader", "GN1"));
    const link = await mk("member", "GN1");
    await guildJoin(makeCtx(lenv, a), link);
    await expect(guildJoin(makeCtx(lenv, b), link)).rejects.toEqual(code("link_used"));
    await Mod.banMember(ctxOf(leader), serverId, a);
    await expect(guildJoin(makeCtx(lenv, a), await mk("member", "GN1"))).rejects.toEqual(code("banned"));
    expect((await guildJoin(makeCtx(lenv, b), await mk("member", "GN1"))).serverId).toBe(serverId);
  });
});

describe("บัญชีใหม่ / rate limit / 18+", () => {
  it("#no-24h-limit: บัญชีอายุ 1 นาทีส่งรูปใน DM ได้ (อัปโหลด + DO) · ห้องเซิร์ฟเวอร์ก็ได้", async () => {
    const fresh = await mkUser({ fresh: true });
    const { owner, room } = await serverWith(fresh);
    const dmId = await startDm(ctxOf(owner), fresh);
    const dm = `dm:${dmId}`;
    const up = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(dm)}`, {
      method: "POST",
      headers: { ...(await headers(fresh)), "Content-Type": "image/png" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(up.status).toBe(201);
    const { key } = (await up.json()) as { key: string };
    const sent = await stub(dm).sendMessage(dm, fresh, { attachments: [key] });
    expect(sent.attachments).toEqual([key]);
    const ok = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { ...(await headers(fresh)), "Content-Type": "image/png" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(ok.status).toBe(201);
  });

  it("จำกัดต่อวันเท่ากันทุกบัญชี (#no-24h-limit): สร้างเซิร์ฟเวอร์ 3 · ข้อความ 15/10 วิ · บัญชีอายุ 1 นาทีไม่ถูกจำกัดเพิ่ม", async () => {
    const fresh = await mkUser({ fresh: true });
    for (const n of ["one", "two", "three"]) await S.createServer(ctxOf(fresh), { name: n, country_zone: "th" });
    await expect(S.createServer(ctxOf(fresh), { name: "four", country_zone: "th" })).rejects.toEqual(code("daily_limit"));
    const old = await mkUser();
    for (const n of ["a1", "a2", "a3"]) await S.createServer(ctxOf(old), { name: n, country_zone: "th" });
    await expect(S.createServer(ctxOf(old), { name: "a4", country_zone: "th" })).rejects.toEqual(code("daily_limit"));
    const f2 = await mkUser({ fresh: true });
    const { room } = await serverWith(f2);
    for (let i = 0; i < 15; i++) await stub(room).sendMessage(room, f2, { content: `m${i}` });
    expect(await rpcErr(() => stub(room).sendMessage(room, f2, { content: "m15" }))).toContain("rate_limited");
  });

  it("ห้อง 18+: วัยรุ่นมองไม่เห็นและเข้าไม่ได้ · ผู้ใหญ่เห็น · มี log", async () => {
    const teen = await mkUser({ birth: birthForAge(15), zone: "vn" });
    const adult = await mkUser();
    const { owner, server } = await serverWith(teen, adult);
    const nsfw = await S.createChannel(ctxOf(owner), server, { name: "18plus" });
    await S.updateChannel(ctxOf(owner), nsfw, { nsfw: true });
    expect((await S.listChannels(ctxOf(teen), server)).map((c) => c.id)).not.toContain(nsfw);
    expect((await S.listChannels(ctxOf(adult), server)).find((c) => c.id === nsfw)?.nsfw).toBe(1);
    const ws = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(`channel:${nsfw}`)}`, { headers: { ...(await headers(teen)), Upgrade: "websocket" } });
    expect(ws.status).toBe(403);
    expect((await Mod.modLog(ctxOf(owner), server)).some((l) => l.action === "nsfw")).toBe(true);
  });
});

describe("ข้อมูลจราจร (พ.ร.บ.คอมพิวเตอร์ ม.26)", () => {
  it("ล็อกอิน = บันทึก IP ต่อ session (ไม่เก็บ UA) · logout = เวลาจบ · append-only · ลบเมื่อครบ 90 วัน · ส่งออกเฉพาะ super admin", async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "traffic@x.test" }) });
    const { devLink } = (await r.json()) as { devLink: string };
    const v = await SELF.fetch(devLink, { redirect: "manual", headers: { "CF-Connecting-IP": "203.0.113.7", "User-Agent": "TestUA/1.0" } });
    const sid = v.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_sid="))!.split(";")[0].split("=")[1];
    const csrf = v.headers.getSetCookie().find((c) => c.startsWith("__Host-eh_csrf="))!.split(";")[0].split("=")[1];
    const row = await env.DB.prepare("SELECT t.* FROM traffic_sessions t JOIN users u ON u.id = t.user_id WHERE u.email = 'traffic@x.test'").first<Record<string, unknown> & { user_id: string }>();
    expect(row).toMatchObject({ ip: "203.0.113.7", src_port: null, ended_at: null });
    expect(Object.keys(row!)).not.toContain("user_agent");
    expect(JSON.stringify(row)).not.toContain("TestUA");
    await SELF.fetch(`${ORIGIN}/api/auth/logout`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${sid}`, "x-csrf-token": csrf, Origin: ORIGIN } });
    const ended = await env.DB.prepare("SELECT ended_at FROM traffic_sessions WHERE user_id = ?").bind(row!.user_id).first<{ ended_at: number }>();
    expect(ended!.ended_at).toBeGreaterThan(0);

    const admin = await mkUser({ admin: true });
    await expect(exportTraffic(ctxOf(admin), { user_id: row!.user_id })).rejects.toEqual(code("super_admin_only"));
    await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(admin).run();
    expect((await exportTraffic(ctxOf(admin), { user_id: row!.user_id })).length).toBe(1);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'traffic_export'").first<{ n: number }>()).toMatchObject({ n: 1 });

    // append-only: แก้ IP/เวลาเริ่ม/เวลาจบย้อนหลังไม่ได้ · ลบก่อน 90 วันไม่ได้
    expect(await rpcErr(() => env.DB.prepare("UPDATE traffic_sessions SET ip = '1.1.1.1' WHERE user_id = ?").bind(row!.user_id).run())).toContain("traffic_append_only");
    expect(await rpcErr(() => env.DB.prepare("UPDATE traffic_sessions SET started_at = 1 WHERE user_id = ?").bind(row!.user_id).run())).toContain("traffic_append_only");
    expect(await rpcErr(() => env.DB.prepare("UPDATE traffic_sessions SET ended_at = ended_at + 1 WHERE user_id = ?").bind(row!.user_id).run())).toContain("traffic_append_only");
    expect(await rpcErr(() => env.DB.prepare("DELETE FROM traffic_sessions WHERE user_id = ?").bind(row!.user_id).run())).toContain("traffic_retention");
    // แถวเก่า 89 วันยังอยู่ · 91 วันถูกลบ
    const day = 24 * 3600_000;
    for (const [ref, age] of [["old89", 89], ["old91", 91]] as const)
      await env.DB.prepare("INSERT INTO traffic_sessions (id, user_id, session_ref, ip, started_at, last_seen_at, ended_at) VALUES (?, ?, ?, '198.51.100.9', ?, ?, ?)")
        .bind(crypto.randomUUID(), row!.user_id, ref, Date.now() - (age + 1) * day, Date.now() - age * day, Date.now() - age * day)
        .run();
    await cleanupTraffic(makeCtx(env, null));
    const left = await env.DB.prepare("SELECT session_ref FROM traffic_sessions WHERE user_id = ? ORDER BY started_at").bind(row!.user_id).all<{ session_ref: string }>();
    expect(left.results.map((r) => r.session_ref)).toEqual(["old89", expect.any(String)]);
  });

  it("SUPER_ADMIN_EMAILS: ล็อกอินอีเมลนี้ (ยืนยันแล้ว) = super admin อัตโนมัติ + audit · อีเมลไม่ยืนยันไม่ได้", async () => {
    const cfg = (uid: string | null) => {
      const c = ctxOf(uid);
      c.env = { ...c.env, SUPER_ADMIN_EMAILS: " Boss@X.test , other@x.test" } as Env;
      return c;
    };
    const boss = await loginWithIdentity(cfg(null), { provider: "email", email: "boss@x.test", emailVerified: true });
    expect(await syncSuperAdmin(cfg(null), boss)).toBe(true);
    expect(await env.DB.prepare("SELECT is_super FROM app_admins WHERE user_id = ?").bind(boss).first()).toMatchObject({ is_super: 1 });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'super_admin_granted' AND detail LIKE ?").bind(`%${boss}%`).first()).toMatchObject({ n: 1 });
    await syncSuperAdmin(cfg(null), boss); // ซ้ำ = ไม่บันทึกซ้ำ
    expect(await env.DB.prepare("SELECT count(*) AS n FROM admin_audit WHERE action = 'super_admin_granted' AND detail LIKE ?").bind(`%${boss}%`).first()).toMatchObject({ n: 1 });
    await expect(exportTraffic(cfg(boss), {})).resolves.toBeInstanceOf(Array);
    // ผ่าน OAuth ที่อีเมลยังไม่ยืนยัน → ไม่ได้
    const fake = await loginWithIdentity(cfg(null), { provider: "google", providerAccountId: "g-other", email: "other@x.test", emailVerified: false });
    expect(await syncSuperAdmin(cfg(null), fake)).toBe(false);
    // ล็อกอินจริงผ่านลิงก์อีเมล → super อัตโนมัติ (ไม่ตั้ง env ในเทสต์ = ไม่ได้)
    const r = await SELF.fetch(`${ORIGIN}/api/auth/email`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ email: "nosuper@x.test" }) });
    await SELF.fetch(((await r.json()) as { devLink: string }).devLink, { redirect: "manual" });
    const ns = await env.DB.prepare("SELECT a.is_super FROM app_admins a JOIN users u ON u.id = a.user_id WHERE u.email = 'nosuper@x.test'").first();
    expect(ns).toBeNull();
  });

  it("ค่าเริ่มต้น production: BETA_MODE=0 (#esport-open) · MEDIA_CAPABILITY_URLS=1 · ไม่มีอีเมล super admin ใน repo · keep_vars", () => {
    const cfg = JSON.parse((wranglerRaw as string).replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as {
      keep_vars: boolean;
      env: { production: { vars: Record<string, string>; keep_vars?: boolean } };
    };
    expect(cfg.env.production.vars).toMatchObject({ BETA_MODE: "0", MEDIA_CAPABILITY_URLS: "1", MIN_AGE: "13", PARENTAL_CONSENT_TH_UNDER20: "1" });
    expect(cfg.env.production.vars.SUPER_ADMIN_EMAILS).toBeUndefined();
    // keep_vars ต้องอยู่ระดับบนสุด (wrangler ไม่รับใน env.*)
    expect(cfg.keep_vars).toBe(true);
    expect(cfg.env.production.keep_vars).toBeUndefined();
  });
});

describe("PDPA: ดาวน์โหลดข้อมูล + ลบบัญชีเอง", () => {
  it("ส่งออกมีโปรไฟล์ + ข้อความของฉัน (รวมเซิร์ฟเวอร์ที่ถูกแบน) · ลบบัญชี = ลบหมด เหลือข้อมูลจราจร + บันทึกคำขอ", async () => {
    const me = await loginWithIdentity(ctxOf(null), { provider: "email", email: "pdpa@x.test", emailVerified: true });
    await completeOnboarding(ctxOf(me), { birth_date: "1995-01-01", country_zone: "th", username: "pdpa_user" });
    await ageAccount(me);
    const { owner, server, room } = await serverWith(me);
    await stub(room).sendMessage(room, me, { content: "ข้อความของฉัน" });
    await Mod.banMember(ctxOf(owner), server, me, "ทดสอบ");
    await env.DB.prepare("INSERT INTO traffic_sessions (id, user_id, session_ref, ip, started_at, last_seen_at) VALUES (?, ?, ?, '198.51.100.1', ?, ?)")
      .bind(crypto.randomUUID(), me, crypto.randomUUID(), Date.now(), Date.now())
      .run();
    const data = await exportMyData(ctxOf(me));
    expect((data.profile as { username: string }).username).toBe("pdpa_user");
    expect(JSON.stringify(data.messages)).toContain("ข้อความของฉัน");
    const res = await SELF.fetch(`${ORIGIN}/api/me/export`, { headers: await headers(me) });
    expect(res.headers.get("Content-Disposition")).toContain("attachment");

    await expect(deleteMyAccount(ctxOf(me), "nope")).rejects.toEqual(code("confirm_required"));
    await deleteMyAccount(ctxOf(me), "DELETE");
    expect(await env.DB.prepare("SELECT 1 AS x FROM users WHERE id = ?").bind(me).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 AS x FROM profiles WHERE id = ?").bind(me).first()).toBeNull();
    expect((await stub(room).exportAuthor(me)).length).toBe(0);
    expect(await env.DB.prepare("SELECT 1 AS x FROM traffic_sessions WHERE user_id = ?").bind(me).first()).not.toBeNull();
    const reqs = await env.DB.prepare("SELECT kind, completed_at FROM data_requests WHERE user_id = ? ORDER BY created_at").bind(me).all<{ kind: string; completed_at: number }>();
    expect(reqs.results.map((r) => r.kind)).toEqual(["export", "export", "delete"]);
  });
});

describe("PDPA: ข้อความในห้องที่ออกไปแล้ว", () => {
  it("ถูกเตะ/ออกเอง/ถูกแบนแล้วปลด/ออกกลุ่ม DM/ห้องถูกลบ → ข้อความยังอยู่ในไฟล์ดาวน์โหลด และถูกลบตอนลบบัญชี · ไฟล์ไม่มีข้อความคนอื่น", async () => {
    const me = await mkUser({ name: "hist_me" });
    const other = await mkUser({ name: "hist_other" });
    const kicked = await serverWith(me, other);
    const left = await serverWith(me, other);
    const banned = await serverWith(me, other);
    const gone = await serverWith(me, other);
    const rooms = [kicked.room, left.room, banned.room, gone.room];
    for (const r of rooms) {
      await stub(r).sendMessage(r, me, { content: `ของฉัน ${r}` });
      await stub(r).sendMessage(r, other, { content: `ความลับคนอื่น ${r}` });
    }
    const third = await mkUser();
    await S.joinDiscoverableServer(ctxOf(third), kicked.server);
    const g = await createGroupDm(ctxOf(other), [me, third], "ทีม");
    const dmRoom = `dm:${g}`;
    await stub(dmRoom).sendMessage(dmRoom, me, { content: "ของฉันใน DM" });
    await stub(dmRoom).sendMessage(dmRoom, other, { content: "ความลับคนอื่นใน DM" });

    await S.kickMember(ctxOf(kicked.owner), kicked.server, me);
    await S.leaveServer(ctxOf(me), left.server);
    await Mod.banMember(ctxOf(banned.owner), banned.server, me, "x");
    await Mod.unbanMember(ctxOf(banned.owner), banned.server, me);
    await S.leaveServer(ctxOf(me), gone.server);
    await S.deleteServer(ctxOf(gone.owner), gone.server);
    await leaveGroupDm(ctxOf(me), g);

    const data = await exportMyData(ctxOf(me));
    const msgs = data.messages as { room: string; room_name: string; items: { content: string }[] }[];
    const text = JSON.stringify(msgs);
    for (const r of rooms) expect(text).toContain(`ของฉัน ${r}`);
    expect(text).toContain("ของฉันใน DM");
    expect(text).not.toContain("ความลับคนอื่น");
    expect(text).not.toContain("hist_other");
    expect(msgs.find((m) => m.room === kicked.room)!.room_name).toBe("Safe srv #general");
    expect(msgs.find((m) => m.room === gone.room)!.room_name).toBe("(ห้องถูกลบแล้ว)");
    expect(msgs.find((m) => m.room === dmRoom)!.room_name).toBe("กลุ่ม DM: ทีม");

    await deleteMyAccount(ctxOf(me), "DELETE");
    for (const r of [...rooms, dmRoom]) {
      expect((await stub(r).exportAuthor(me)).length).toBe(0);
      expect((await stub(r).exportAuthor(other)).length).toBe(1);
    }
    expect(await env.DB.prepare("SELECT count(*) AS n FROM room_history WHERE user_id = ?").bind(me).first()).toMatchObject({ n: 0 });
  });

  it("เจ้าของลบบัญชี (เซิร์ฟเวอร์ถูกลบตาม) → สมาชิกยังดาวน์โหลดข้อความตัวเองได้", async () => {
    const me = await mkUser();
    const { owner, room } = await serverWith(me);
    await stub(room).sendMessage(room, me, { content: "ข้อความก่อนเซิร์ฟเวอร์หาย" });
    await deleteMyAccount(ctxOf(owner), "DELETE");
    expect(JSON.stringify((await exportMyData(ctxOf(me))).messages)).toContain("ข้อความก่อนเซิร์ฟเวอร์หาย");
  });
});

describe("เบต้าปิด + ร่างกฎหมาย + แจ้งบั๊ก", () => {
  const beta: Env = { ...env, BETA_MODE: "1" };
  it("BETA_MODE: ไม่มีโค้ดสมัครไม่ได้ · เฉพาะโซนไทย · โค้ดใช้ได้ตามจำนวน · waitlist ต้องยินยอม", async () => {
    const admin = await mkUser({ admin: true });
    const c = await Safety.createBetaCode(ctxOf(admin), { max_uses: 1 });
    const u1 = await mkUser({ onboard: false });
    await expect(completeOnboarding(makeCtx(beta, u1), { birth_date: "1995-01-01", country_zone: "th", username: "beta_one" })).rejects.toEqual(code("beta_code_required"));
    await expect(completeOnboarding(makeCtx(beta, u1), { birth_date: "1995-01-01", country_zone: "vn", username: "beta_one", beta_code: c })).rejects.toEqual(code("beta_th_only"));
    await completeOnboarding(makeCtx(beta, u1), { birth_date: "1995-01-01", country_zone: "th", username: "beta_one", beta_code: c });
    const u2 = await mkUser({ onboard: false });
    await expect(completeOnboarding(makeCtx(beta, u2), { birth_date: "1995-01-01", country_zone: "th", username: "beta_two", beta_code: c })).rejects.toEqual(code("beta_code_invalid"));
    await expect(Safety.joinWaitlist(makeCtx(beta, null), { email: "wait@x.test", consent: false })).rejects.toEqual(code("consent_required"));
    await Safety.joinWaitlist(makeCtx(beta, null), { email: "wait@x.test", consent: true });
    expect((await Safety.waitlistSummary(ctxOf(admin))).total).toBeGreaterThanOrEqual(1);
  });

  it("BETA_MODE: super admin (SUPER_ADMIN_EMAILS) คนแรกสมัครได้โดยไม่ต้องมีโค้ด แล้วสร้างโค้ดเชิญได้ · คนทั่วไปยังต้องมีโค้ด", async () => {
    const prod: Env = { ...env, BETA_MODE: "1", SUPER_ADMIN_EMAILS: "first-boss@x.test" };
    const boss = await loginWithIdentity(makeCtx(prod, null), { provider: "email", email: "first-boss@x.test", emailVerified: true });
    await syncSuperAdmin(makeCtx(prod, null), boss);
    await completeOnboarding(makeCtx(prod, boss), { birth_date: "1990-01-01", country_zone: "th", username: "first_boss" });
    const c = await Safety.createBetaCode(makeCtx(prod, boss), { max_uses: 5 });
    expect(c).toMatch(/^BETA-/);
    const other = await loginWithIdentity(makeCtx(prod, null), { provider: "email", email: "not-boss@x.test", emailVerified: true });
    await syncSuperAdmin(makeCtx(prod, null), other);
    await expect(completeOnboarding(makeCtx(prod, other), { birth_date: "1990-01-01", country_zone: "th", username: "not_boss" })).rejects.toEqual(code("beta_code_required"));
  });

  it("#esport-prod-fix1: หน้า onboarding แสดงช่องโค้ดเบต้าตามกติกาเดียวกับ server (super admin ไม่ต้องกรอก)", async () => {
    const prod: Env = { ...env, BETA_MODE: "1", SUPER_ADMIN_EMAILS: "fix1-boss@x.test" };
    const boss = await loginWithIdentity(makeCtx(prod, null), { provider: "email", email: "fix1-boss@x.test", emailVerified: true });
    await syncSuperAdmin(makeCtx(prod, null), boss);
    const user = await loginWithIdentity(makeCtx(prod, null), { provider: "email", email: "fix1-user@x.test", emailVerified: true });
    expect(await needsBetaCode(makeCtx(prod, boss))).toBe(false);
    expect(await needsBetaCode(makeCtx(prod, user))).toBe(true);
    expect(await needsBetaCode(makeCtx({ ...env, BETA_MODE: "0" }, user))).toBe(false);
    // super admin บันทึกได้โดยไม่ส่งโค้ด (เหมือนที่หน้าไม่แสดงช่อง) · คนทั่วไปยังต้องมีโค้ด
    await completeOnboarding(makeCtx(prod, boss), { birth_date: "1990-01-01", country_zone: "th", username: "fix1_boss" });
    expect(await needsBetaCode(makeCtx(prod, boss))).toBe(false);
    await expect(completeOnboarding(makeCtx(prod, user), { birth_date: "1990-01-01", country_zone: "th", username: "fix1_user" })).rejects.toEqual(code("beta_code_required"));
  });

  it("#esport-prod-fix1: ชื่อผู้ใช้ a-z 0-9 _ 3–24 ตัว (ตัวพิมพ์ใหญ่ถูกแปลงเป็นเล็ก · อักขระอื่นไม่ผ่าน)", async () => {
    const u1 = await mkUser({ onboard: false });
    const me = await completeOnboarding(ctxOf(u1), { birth_date: "1995-01-01", country_zone: "th", username: "Fix1_Upper" });
    expect(me.username).toBe("fix1_upper");
    const u2 = await mkUser({ onboard: false });
    for (const bad of ["ab", "has-dash", "ไทย_name", "a".repeat(25), "dot.name"]) {
      await expect(completeOnboarding(ctxOf(u2), { birth_date: "1995-01-01", country_zone: "th", username: bad })).rejects.toEqual(code("invalid_username"));
    }
  });

  it("#esport-open: BETA_MODE=0 ไม่ต้องมีโค้ด ทุกโซน — แต่อายุขั้นต่ำ 13 / ยินยอมผู้ปกครองไทย <20 / teen-by-default / กันสแปม ยังทำงาน", async () => {
    const open: Env = { ...env, BETA_MODE: "0" };
    // ทุกโซน ไม่ต้องมีโค้ด
    const vn = await mkUser({ onboard: false });
    await completeOnboarding(makeCtx(open, vn), { birth_date: "1995-01-01", country_zone: "vn", username: "open_vn" });
    expect(await needsBetaCode(makeCtx(open, vn))).toBe(false);
    // อายุต่ำกว่า 13 สมัครไม่ได้
    const kid = await mkUser({ onboard: false });
    await expect(completeOnboarding(makeCtx(open, kid), { birth_date: birthForAge(12), country_zone: "vn", username: "open_kid" })).rejects.toEqual(code("under_minimum_age"));
    // ไทย 13–19 → รอผู้ปกครองยินยอม (ใช้งานไม่ได้จนกว่ายินยอม)
    const th = await mkUser({ onboard: false });
    const p = await completeOnboarding(makeCtx(open, th), { birth_date: birthForAge(16), country_zone: "th", username: "open_th16" });
    expect(p.account_status).toBe("pending_consent");
    await expect(S.createServer(makeCtx(open, th), { name: "x", country_zone: "th" })).rejects.toEqual(code("parental_consent_required"));
    // teen-by-default: วัยรุ่นรับ DM คนแปลกหน้าไม่ได้
    const teen = await mkUser({ onboard: false });
    await completeOnboarding(makeCtx(open, teen), { birth_date: birthForAge(15), country_zone: "vn", username: "open_teen" });
    const { canDm } = await import("../src/server/authz");
    expect(await canDm(env.DB, vn, teen, Date.now())).toBe(false);
    // #no-24h-limit: บัญชีอายุ 1 นาทีสร้างเซิร์ฟเวอร์ได้เท่าบัญชีปกติ
    const fresh = await mkUser({ fresh: true });
    await S.createServer(makeCtx(open, fresh), { name: "f1", country_zone: "th" });
    await S.createServer(makeCtx(open, fresh), { name: "f2", country_zone: "th" });
  });

  it("#arena-no-age-step-ก: onboarding ไม่ถามวันเกิด/ไม่มีช่องติ๊ก → อายุ unknown (ถือเป็นผู้เยาว์) + บันทึกการยอมรับเวอร์ชัน", async () => {
    const u = await mkUser({ onboard: false });
    const h = await headers(u);
    const r = await SELF.fetch(`${ORIGIN}/api/me/onboarding`, { method: "POST", headers: h, body: JSON.stringify({ country_zone: "th", username: "legal_u" }) });
    expect(r.status).toBe(200);
    const me = (await r.json()) as { age_group: string; birth_date: string | null; parental_consent: string; account_status: string };
    expect(me.birth_date).toBeNull();
    expect(me.age_group).toBe("unknown");
    expect(me.parental_consent).toBe("not_required");
    const p = await env.DB.prepare("SELECT allow_stranger_dm FROM profiles WHERE id = ?").bind(u).first<{ allow_stranger_dm: number }>();
    expect(p?.allow_stranger_dm).toBe(0); // ไม่รู้อายุ = ปิด DM คนแปลกหน้า
    // API เก่าที่ยังส่งวันเกิดมา ยังตรวจเหมือนเดิม
    const v = await mkUser({ onboard: false });
    const bad = await SELF.fetch(`${ORIGIN}/api/me/onboarding`, { method: "POST", headers: await headers(v), body: JSON.stringify({ country_zone: "th", username: "legal_v", birth_date: "2020-01-01" }) });
    expect(bad.status).toBe(422);
    const rows = await env.DB.prepare("SELECT doc, version FROM legal_acceptances WHERE user_id = ?").bind(u).all<{ doc: string; version: string }>();
    expect(rows.results.map((r) => r.doc).sort()).toEqual(["guidelines", "privacy", "terms"]);
  });

  it("แจ้งบั๊ก → คิวแอดมิน · error ฝั่ง server สรุปใน /admin", async () => {
    const u = await mkUser();
    const admin = await mkUser({ admin: true });
    await Safety.submitFeedback(ctxOf(u), { kind: "bug", message: "กดส่งรูปแล้วค้าง", page: "/c/x" }, "UA");
    expect(JSON.stringify(await Safety.feedbackQueue(ctxOf(admin)))).toContain("กดส่งรูปแล้วค้าง");
    await Safety.recordServerError(env, "POST /api/x 500", "boom");
    await Safety.recordServerError(env, "POST /api/x 500", "boom2");
    const errs = (await Safety.errorSummary(ctxOf(admin))) as { key: string; count: number }[];
    expect(errs.find((e) => e.key === "POST /api/x 500")?.count).toBe(2);
  });
});

describe("/games cache + รูปแนบ URL สุ่ม", () => {
  it("อันดับต่อโซนถูก cache (ผลเดิมแม้ข้อมูลเปลี่ยนภายใน 10 นาที)", async () => {
    const u = await mkUser({ zone: "kr" });
    await Games.setPlaying(ctxOf(u), "g-dota2");
    const first = await Games.zoneRanking(ctxOf(u), "kr");
    await Games.setPlaying(ctxOf(u), "g-rust");
    const second = await Games.zoneRanking(ctxOf(u), "kr");
    expect(second.map((r) => r.gameId)).toEqual(first.map((r) => r.gameId));
  });

  it("/m/<uuid>.png เปิดได้โดยไม่ต้องล็อกอิน (cache ได้) · ลบข้อความแล้ว URL ใช้ไม่ได้", async () => {
    const m = await mkUser();
    const { owner, room } = await serverWith(m);
    const up = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { ...(await headers(m)), "Content-Type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    const { key } = (await up.json()) as { key: string };
    const file = key.split("/").pop()!;
    const anon = await SELF.fetch(`${ORIGIN}/m/${file}`);
    expect(anon.status).toBe(200);
    expect(anon.headers.get("Cache-Control")).toContain("public");
    const msg = await stub(room).sendMessage(room, m, { attachments: [key] });
    await stub(room).hideMessage(msg.id, owner, false);
    expect((await SELF.fetch(`${ORIGIN}/m/${crypto.randomUUID()}.png`)).status).toBe(404);
    expect((await handleApi(new Request(`${ORIGIN}/m/${file}?nocache=1`), env))!.status).toBe(404);
  });
});
