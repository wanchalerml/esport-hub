/** #admin-user-list: รายการบัญชีผู้ใช้ในหน้าแอดมิน (อ่านอย่างเดียว · แอดมินเท่านั้น · ไม่คืนวันเกิด/อีเมลเต็ม) */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeCtx } from "../src/server/ctx";
import { ADMIN_USERS_PAGE, listUsers, maskEmail, thDate, thDayStart } from "../src/server/services/admin-users";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });

describe("#admin-user-list", () => {
  it("ไม่ใช่แอดมิน = forbidden · ไม่ล็อกอิน = unauthorized", async () => {
    const plain = await mkUser();
    await expect(listUsers(ctxOf(plain))).rejects.toEqual(code("forbidden"));
    await expect(listUsers(ctxOf(null))).rejects.toBeTruthy();
  });

  it("ใหม่สุดก่อน · ค้นชื่อ/@ · ป้ายเด็ก · อีเมลปิดบางส่วน · ไม่มี birth_date · วิธีเข้า", async () => {
    const admin = await mkUser({ admin: true });
    const kid = await mkUser({ name: "Kidzz Lao", birth: birthForAge(14) });
    const g = await mkUser({ name: "Gooo Zz" });
    await env.DB.prepare("INSERT INTO auth_accounts (provider, provider_account_id, user_id, created_at) VALUES ('google', ?, ?, 0)").bind(`g-${g}`, g).run();
    await env.DB.prepare("UPDATE users SET created_at = ? WHERE id = ?").bind(Date.now() - 1000, g).run();
    const r = await listUsers(ctxOf(admin), { q: "zz" });
    expect(r.rows.map((x) => x.id)).toEqual([g, kid]);
    const kidRow = r.rows.find((x) => x.id === kid)!;
    expect(kidRow.age).toBe("teen");
    expect(kidRow.method).toBe("email");
    expect(r.rows[0].method).toBe("google");
    expect(kidRow.email).toBe(`${kid[0]}***@x.test`);
    expect(JSON.stringify(r)).not.toContain("birth_date");
    expect(JSON.stringify(r)).not.toContain(`${kid}@x.test`);
    const kidName = (await env.DB.prepare("SELECT username FROM profiles WHERE id = ?").bind(kid).first<{ username: string }>())!.username;
    expect((await listUsers(ctxOf(admin), { q: `@${kidName}` })).rows.map((x) => x.id)).toEqual([kid]);
    // อักษร % _ ไม่ใช่ wildcard
    expect((await listUsers(ctxOf(admin), { q: "%" })).matched).toBe(0);
  });

  it("หัวการ์ด ทั้งหมด/ใหม่วันนี้/7 วัน/ใช้งานวันนี้ + กรองช่วงวัน (วันที่ไทย) + หน้าละ 50", async () => {
    const admin = await mkUser({ admin: true });
    const now = Date.now();
    const fixedNow = thDayStart(now) + 12 * 3600_000; // เที่ยงวันไทย
    const ids: string[] = [];
    for (let i = 0; i < 55; i++) ids.push(await mkUser({ name: `Pg${i}` }));
    // 3 คนวันนี้ (ไทย) · 2 คน 3 วันก่อน · ที่เหลือ 30 วันก่อน
    const day = 24 * 3600_000;
    for (const [i, id] of ids.entries()) {
      const t = i < 3 ? fixedNow - 3600_000 : i < 5 ? fixedNow - 3 * day : fixedNow - 30 * day;
      await env.DB.prepare("UPDATE users SET created_at = ? WHERE id = ?").bind(t, id).run();
    }
    await env.DB.prepare("UPDATE profiles SET last_seen_at = ? WHERE id = ?").bind(fixedNow - 60_000, ids[10]).run();
    const ctx = makeCtx(env, admin);
    ctx.now = () => fixedNow;
    const all = await listUsers(ctx);
    expect(all.stats.total).toBeGreaterThanOrEqual(56);
    expect(all.stats.today).toBeGreaterThanOrEqual(3);
    expect(all.stats.week).toBeGreaterThanOrEqual(all.stats.today + 2);
    expect(all.stats.activeToday).toBeGreaterThanOrEqual(1);
    expect(all.rows).toHaveLength(ADMIN_USERS_PAGE);
    expect(all.rows.every((r, i, a) => i === 0 || a[i - 1].created_at >= r.created_at)).toBe(true);
    const p2 = await listUsers(ctx, { page: 2 });
    expect(p2.page).toBe(2);
    expect(p2.rows.some((r) => all.rows.some((x) => x.id === r.id))).toBe(false);
    // ช่วงวัน = วันนี้ (ไทย) เท่านั้น → 3 คนนี้อยู่ครบ ไม่มีคน 3 วันก่อน
    const d = new Date(fixedNow + 7 * 3600_000).toISOString().slice(0, 10);
    const todayOnly = await listUsers(ctx, { from: d, to: d, q: "Pg" });
    expect(todayOnly.rows.map((r) => r.id).sort()).toEqual(ids.slice(0, 3).sort());
    expect(thDate("bad")).toBeNull();
  });

  it("maskEmail", () => {
    expect(maskEmail("alice@gmail.com")).toBe("a***@gmail.com");
    expect(maskEmail(null)).toBeNull();
    expect(maskEmail("@x")).toBe("***");
  });
});

describe("#admin-user-list-plus: มาจากไหน + กราฟรายวัน", () => {
  it("บันทึกช่องทางตอนสมัคร: ลิงก์เชิญเซิร์ฟเวอร์/ลิงก์เพื่อน = invite + คนเชิญ · sso · google · email · ref · hash IP 8 ตัว", async () => {
    const { loginWithIdentity } = await import("../src/server/auth/session");
    const { myFriendLink } = await import("../src/server/services/friends");
    const inviter = await mkUser({ name: "Inviter Zz" });
    const code = "e2e" + crypto.randomUUID().slice(0, 8);
    const srv = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO servers (id, name, owner_id, country_zone, created_at) VALUES (?, 'Srv', ?, 'th', 0)").bind(srv, inviter).run();
    await env.DB.prepare("INSERT INTO invites (code, server_id, created_by, created_at) VALUES (?, ?, ?, 0)").bind(code, srv, inviter).run();
    const fl = await myFriendLink(ctxOf(inviter));
    const at = (ip: string) => makeCtx(env, null, ip);
    const a = await loginWithIdentity(at("192.0.2.10"), { provider: "email", email: "src-a@x.test", emailVerified: true }, { via: "email", next: `/chat/invite/${code}?utm_source=fb_group` });
    const b = await loginWithIdentity(at("192.0.2.10"), { provider: "google", providerAccountId: "src-b", email: "src-b@x.test", emailVerified: true }, { via: "google", next: `/f/${fl.token}` });
    const c = await loginWithIdentity(at("192.0.2.11"), { provider: "google", providerAccountId: "src-c", email: "src-c@x.test", emailVerified: true }, { via: "sso", next: "/home?ref=superapp" });
    const d = await loginWithIdentity(at("192.0.2.12"), { provider: "email", email: "src-d@x.test", emailVerified: true }, { via: "email", next: "/invite/nope" });
    const e = await loginWithIdentity(at("192.0.2.12"), { provider: "google", providerAccountId: "src-e", email: "src-e@x.test", emailVerified: true });
    const row = (id: string) => env.DB.prepare("SELECT signup_source AS s, signup_inviter AS i, signup_ref AS r, signup_ip8 AS ip FROM users WHERE id = ?").bind(id).first<{ s: string; i: string | null; r: string | null; ip: string | null }>();
    const ra = (await row(a))!;
    expect(ra).toMatchObject({ s: "invite", i: inviter, r: "fb_group" });
    expect(await row(b)).toMatchObject({ s: "invite", i: inviter });
    expect(await row(c)).toMatchObject({ s: "sso", i: null, r: "superapp" });
    expect(await row(d)).toMatchObject({ s: "email", i: null });
    expect(await row(e)).toMatchObject({ s: "google" });
    expect(ra.ip).toHaveLength(8);
    expect((await row(b))!.ip).toBe(ra.ip);
    expect((await row(c))!.ip).not.toBe(ra.ip);
    // ล็อกอินซ้ำไม่เปลี่ยนช่องทาง
    await loginWithIdentity(at("192.0.2.99"), { provider: "google", providerAccountId: "src-e", email: "src-e@x.test", emailVerified: true }, { via: "sso", next: `/f/${fl.token}` });
    expect(await row(e)).toMatchObject({ s: "google" });

    const admin = await mkUser({ admin: true });
    const viaIp = await listUsers(ctxOf(admin), { ip: ra.ip });
    expect(viaIp.rows.map((r) => r.id).sort()).toEqual([a, b].sort());
    const sso = await listUsers(ctxOf(admin), { source: "sso" });
    expect(sso.rows.every((r) => r.source === "sso")).toBe(true);
    expect(sso.rows.some((r) => r.id === c)).toBe(true);
    const bRow = (await listUsers(ctxOf(admin), { source: "invite" })).rows.find((r) => r.id === b)!;
    expect(bRow.inviter).toBe("Inviter Zz");
    // บัญชีเก่า (mkUser เขียนตรง ไม่ผ่าน loginWithIdentity) = ไม่ทราบ
    expect((await listUsers(ctxOf(admin), { source: "unknown" })).rows.some((r) => r.id === inviter)).toBe(true);
    // ยอดต่อช่องทาง 7/30 วัน + กราฟ 30 วัน
    const all = await listUsers(ctxOf(admin));
    expect(all.daily).toHaveLength(30);
    expect(all.daily.at(-1)!.counts.sso).toBeGreaterThanOrEqual(1);
    expect(all.bySource.sso.d7).toBeGreaterThanOrEqual(1);
    expect(all.bySource.invite.d30).toBeGreaterThanOrEqual(all.bySource.invite.d7);
    expect(all.daily.reduce((n, d) => n + d.total, 0)).toBe(Object.values(all.bySource).reduce((n, v) => n + v.d30, 0));
  });
});
