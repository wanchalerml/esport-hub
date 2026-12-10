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
