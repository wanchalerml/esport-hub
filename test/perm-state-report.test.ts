/** #perm-state-report (แผน v38): แอปรายงานสิทธิ์ 4 ข้อพร้อม token FCM → แอดมิน (super) ดูว่าเครื่องไหนสายไม่เด้งเพราะข้อไหน */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import * as Push from "../src/server/services/push";
import { fcmDevicesForAdmin, PERM_STALE_MS } from "../src/server/services/fcm-devices";
import { ctxOf, mkUser } from "./helpers";
import migration from "../migrations/0052_fcm_perms.sql?raw";

const ORIGIN = "https://example.com";
const APP = { app: "com.aaiixz.arena", ver: "1.5.0" };
const tok = (s: string) => `perm-state-${s}-`.padEnd(40, "x");
const row = (t: string) => env.DB.prepare("SELECT perm_notif n, perm_full_screen f, perm_battery b, perm_sound s, perms_at at, android_sdk sdk, model FROM fcm_tokens WHERE token = ?").bind(t).first<Record<string, unknown>>();

async function post(uid: string, body: unknown, withCsrf = true) {
  const s = await createSession(ctxOf(uid), uid);
  return SELF.fetch(`${ORIGIN}/api/push/fcm`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${s.token}`, Origin: ORIGIN, "Content-Type": "application/json", ...(withCsrf ? { "x-csrf-token": s.csrf } : {}) }, body: JSON.stringify(body) });
}
async function mkSuper() {
  const id = await mkUser({ admin: true });
  await env.DB.prepare("UPDATE app_admins SET is_super = 1 WHERE user_id = ?").bind(id).run();
  return id;
}

describe("#perm-state-report: migration", () => {
  it("เพิ่มคอลัมน์ล้วน (ALTER TABLE fcm_tokens ADD COLUMN) · ไม่มี DROP/UPDATE/DELETE/INSERT", () => {
    const sql = migration.replace(/^--.*$/gm, "");
    const stmts = sql.split(";").map((x) => x.trim()).filter(Boolean);
    expect(stmts.length).toBeGreaterThan(0);
    for (const s of stmts) expect(s).toMatch(/^ALTER TABLE fcm_tokens ADD COLUMN \w+ /);
    expect(sql).not.toMatch(/\b(DROP|UPDATE|DELETE|INSERT|RENAME)\b/i);
  });
});

describe("#perm-state-report: POST /api/push/fcm", () => {
  it("ไม่มี x-csrf-token (มี session) = 403 csrf_token · ไม่มีแถวเกิด (กันบั๊กเดิม)", async () => {
    const u = await mkUser();
    const r = await post(u, { token: tok("nocsrf"), ...APP, perms: { notif: true } }, false);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "csrf_token" });
    expect(await row(tok("nocsrf"))).toBeNull();
  });

  it("มี csrf + perms/androidSdk/model → เก็บในแถวของเครื่อง + permsAt · ส่งซ้ำแบบไม่มี perms ไม่ล้างค่าเดิม", async () => {
    const u = await mkUser();
    const r = await post(u, { token: tok("ok"), ...APP, androidSdk: 34, model: "Samsung SM-A546E", perms: { notif: true, fullScreen: false, battery: false, sound: null } });
    expect(r.status).toBe(200);
    const a = await row(tok("ok"));
    expect(a).toMatchObject({ n: 1, f: 0, b: 0, s: null, sdk: 34, model: "Samsung SM-A546E" });
    expect(a!.at).toBeGreaterThan(0);
    expect((await post(u, { token: tok("ok"), ...APP })).status).toBe(200);
    expect(await row(tok("ok"))).toMatchObject({ n: 1, f: 0, b: 0, sdk: 34, model: "Samsung SM-A546E" });
  });

  it("perms/androidSdk/model ผิดรูป/ผิดชนิด/ไม่รู้จัก = 200 ลงทะเบียน token ได้ ไม่เก็บค่าเสีย", async () => {
    const u = await mkUser();
    const bad: unknown[] = [
      { perms: "yes", androidSdk: "34", model: 123 },
      { perms: [true, false], androidSdk: 3.5, model: "x".repeat(81) },
      { perms: { notif: "true", fullScreen: 1, battery: {}, sound: [] }, androidSdk: 1000, model: "a\u0000b" },
      { perms: { foo: true }, androidSdk: null, model: null, extra: { deep: 1 } },
    ];
    for (const [i, b] of bad.entries()) {
      const t = tok(`bad${i}`);
      expect((await post(u, { token: t, ...APP, ...(b as object) })).status, `case ${i}`).toBe(200);
      expect(await row(t), `case ${i}`).toMatchObject({ n: null, f: null, b: null, s: null, at: null, sdk: null, model: null });
    }
  });
});

describe("#perm-state-report: fcmDevicesForAdmin", () => {
  it("ไม่ใช่ super admin = forbidden · super เห็นสรุปตามลำดับ เต็มจอ > แบต > แจ้งเตือน > เสียง · ไม่คืน token", async () => {
    const target = await mkUser();
    const t = tok("view");
    await Push.registerFcm(ctxOf(target), { token: t, ...APP, androidSdk: 34, model: "Pixel 8", perms: { notif: false, fullScreen: false, battery: true, sound: false } });
    const t2 = tok("view2");
    await Push.registerFcm({ ...ctxOf(target), now: () => Date.now() + 1000 }, { token: t2, ...APP, perms: { notif: true, fullScreen: true, battery: true, sound: true } });
    await expect(fcmDevicesForAdmin(ctxOf(await mkUser({ admin: true })), target)).rejects.toMatchObject({ message: "super_admin_only" });
    await expect(fcmDevicesForAdmin(ctxOf(target), target)).rejects.toMatchObject({ message: "super_admin_only" });
    const res = (await fcmDevicesForAdmin(ctxOf(await mkSuper()), target))!;
    expect(res.devices).toHaveLength(2);
    const bad = res.devices.find((d) => d.model === "Pixel 8")!;
    expect(bad.blocked).toEqual(["fullScreen", "notif", "sound"]); // ลำดับตาม PERM_ORDER: เต็มจอ > แบต > แจ้งเตือน > เสียง (แบตผ่านจึงไม่อยู่)
    expect(bad.perms).toEqual({ notif: false, fullScreen: false, battery: true, sound: false });
    expect(res.devices.find((d) => d.model === null)!.blocked).toEqual([]);
    const json = JSON.stringify(res);
    expect(json).not.toContain(t);
    expect(json).not.toContain(t2);
    expect(json).not.toMatch(/token/i);
  });

  it("permsAt เก่ากว่า 30 วัน = ไม่ทราบ (perms เป็น null · ไม่มี blocked) · ไม่เคยรายงาน = ไม่ทราบ · หาด้วย id/username ตรงตัว", async () => {
    const target = await mkUser();
    const old = Date.now() - PERM_STALE_MS - 86_400_000;
    await Push.registerFcm({ ...ctxOf(target), now: () => old }, { token: tok("old"), ...APP, perms: { notif: false, fullScreen: false, battery: false, sound: false } });
    await Push.registerFcm({ ...ctxOf(target), now: () => old + 1000 }, { token: tok("never"), ...APP });
    const sup = ctxOf(await mkSuper());
    const res = (await fcmDevicesForAdmin(sup, target))!;
    for (const d of res.devices) {
      expect(d.stale).toBe(true);
      expect(d.perms).toEqual({ notif: null, fullScreen: null, battery: null, sound: null });
      expect(d.blocked).toEqual([]);
    }
    const uname = await env.DB.prepare("SELECT username FROM profiles WHERE id = ?").bind(target).first<{ username: string | null }>();
    if (uname?.username) expect((await fcmDevicesForAdmin(sup, uname.username))?.user.id).toBe(target);
    expect(await fcmDevicesForAdmin(sup, "no-such-user-xyz")).toBeNull();
    expect(await fcmDevicesForAdmin(sup, "  ")).toBeNull();
  });
});
