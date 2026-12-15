/** #play-account-pages: ตรวจ UA แอป · ช่องข้อความลบบัญชีมีแค่ th/en (Kelvin/ทนายใส่เอง) · smoke + summary migration */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Ctx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { deleteAccount } from "../src/server/services/consent";
import { mkUser } from "./helpers";
import { ACCOUNT_DELETION_TEXT } from "../src/legal/account-deletion";
import { isArenaApp } from "../src/lib/arena-app";
import smoke from "../scripts/smoke-production.sh?raw";
import deployWf from "../.github/workflows/deploy-production.yml?raw";
import ciWf from "../.github/workflows/ci.yml?raw";
import migrateSh from "../scripts/d1-migrate.sh?raw";

describe("#play-account-pages", () => {
  it("isArenaApp: ArenaApp/1 เท่านั้น", () => {
    expect(isArenaApp("Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile ArenaApp/1")).toBe(true);
    expect(isArenaApp("Mozilla/5.0 ArenaApp/1.0.3 (Android)")).toBe(true);
    expect(isArenaApp("Mozilla/5.0 Chrome/131 Mobile")).toBe(false);
    expect(isArenaApp("Mozilla/5.0 ArenaApp/10")).toBe(false);
    expect(isArenaApp("Mozilla/5.0 NotArenaApp/1")).toBe(false);
    expect(isArenaApp(null)).toBe(false);
  });

  it("ช่องข้อความลบบัญชี: th/en เท่านั้น", () => {
    expect(Object.keys(ACCOUNT_DELETION_TEXT).sort()).toEqual(["en", "th"]);
  });

  it("smoke ทุก deploy: /account/delete /privacy /terms ต้อง 200 (ไม่ใช่ = แดง)", () => {
    const s = smoke;
    expect(s).toContain("for p in /chat/account/delete /chat/privacy /chat/terms; do");
    expect(s).toMatch(/ต้องเป็น 200"; fail=1/);
  });

  it("deploy-production: migration ลง Summary + ตรวจ d1_migrations ล่าสุด", () => {
    // #deploy-mig-assert-fix: ย้ายไป scripts/d1-migrate.sh (เทสต์ด้วย wrangler ปลอมใน scripts/d1-migrate.test.sh · CI job check)
    expect(deployWf).toContain("run: bash scripts/d1-migrate.sh");
    expect(migrateSh).toContain("### D1 migrations");
    expect(migrateSh).toContain("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1");
    expect(migrateSh).toContain("No migrations to apply");
    // grep หาชื่อที่ apply ต้องไม่ทำให้สคริปต์ล้มเมื่อไม่มี migration ใหม่
    expect(migrateSh).toMatch(/applied=\$\(grep[^\n]*\|\| true\)/);
    expect(ciWf).toContain("bash scripts/d1-migrate.test.sh");
  });
});

describe("#play-account-pages 1ก: ลบบัญชี = ลบเรื่องแจ้งปัญหาของผู้ใช้ทั้งแถว (รวมรูป D1/R2)", () => {
  it("feedback + feedback_followups + รูปแนบ ของผู้ใช้หายหมด · ของคนอื่นอยู่ครบ · หัวกลุ่มถูกยกให้คนอื่น", async () => {
    const uid = await mkUser();
    const other = await mkUser();
    const deleted: string[] = [];
    const REPORTS = { delete: async (k: string | string[]) => void deleted.push(...(Array.isArray(k) ? k : [k])) } as unknown as R2Bucket;
    const ctx: Ctx = { env: { ...env, REPORTS } as Env, db: env.DB, userId: uid, now: () => Date.now(), ip: null };
    const fb = (id: string, user: string, at: number, group: string | null = null) =>
      env.DB.prepare("INSERT INTO feedback (id, user_id, kind, message, created_at, group_id) VALUES (?, ?, 'bug', 'หน้าจอค้าง', ?, ?)").bind(id, user, at, group);
    const img = (table: "feedback_images" | "feedback_followup_images", col: string, id: string, key: string | null) =>
      env.DB.prepare(`INSERT INTO ${table} (${col}, n, mime, size, r2_key, data, created_at) VALUES (?, 1, 'image/png', 10, ?, ?, 1)`).bind(id, key, key ? null : new Uint8Array([1, 2]));
    const fu = (id: string, fbId: string, user: string) => env.DB.prepare("INSERT INTO feedback_followups (id, feedback_id, user_id, note, created_at) VALUES (?, ?, ?, 'ยังไม่ได้', 1)").bind(id, fbId, user);
    await env.DB.batch([
      fb("pa-mine-head", uid, 1), // หัวกลุ่ม
      fb("pa-other-1", other, 2, "pa-mine-head"),
      fb("pa-other-2", other, 3, "pa-mine-head"),
      fb("pa-mine-2", uid, 4),
      fb("pa-other-own", other, 5),
      img("feedback_images", "feedback_id", "pa-mine-head", "report/pa-mine-head/1"),
      img("feedback_images", "feedback_id", "pa-mine-2", null),
      img("feedback_images", "feedback_id", "pa-other-own", "report/pa-other-own/1"),
      fu("pa-fu-mine", "pa-mine-2", uid),
      fu("pa-fu-on-mine", "pa-mine-head", other), // ติดตามใต้เรื่องของผู้ใช้
      fu("pa-fu-other", "pa-other-own", other),
      img("feedback_followup_images", "followup_id", "pa-fu-mine", "report/fu/pa-fu-mine/1"),
      img("feedback_followup_images", "followup_id", "pa-fu-other", "report/fu/pa-fu-other/1"),
    ]);
    await deleteAccount(ctx, uid);
    const ids = async (q: string) => (await env.DB.prepare(q).all<{ id: string }>()).results.map((r) => r.id).sort();
    expect(await ids("SELECT id FROM feedback WHERE id LIKE 'pa-%'")).toEqual(["pa-other-1", "pa-other-2", "pa-other-own"]);
    expect(await ids("SELECT id FROM feedback_followups WHERE id LIKE 'pa-%'")).toEqual(["pa-fu-other"]);
    expect(await ids("SELECT feedback_id AS id FROM feedback_images WHERE feedback_id LIKE 'pa-%'")).toEqual(["pa-other-own"]);
    expect(await ids("SELECT followup_id AS id FROM feedback_followup_images WHERE followup_id LIKE 'pa-%'")).toEqual(["pa-fu-other"]);
    expect(deleted.sort()).toEqual(["report/fu/pa-fu-mine/1", "report/pa-mine-head/1"]);
    // กลุ่มไม่แตก: เรื่องเก่าสุดของคนอื่นเป็นหัวแทน
    const g = (await env.DB.prepare("SELECT id, group_id FROM feedback WHERE id IN ('pa-other-1', 'pa-other-2') ORDER BY id").all()).results;
    expect(g).toEqual([{ id: "pa-other-1", group_id: null }, { id: "pa-other-2", group_id: "pa-other-1" }]);
    expect(await env.DB.prepare("SELECT 1 FROM feedback WHERE user_id = ?").bind(uid).first()).toBeNull();
    await env.DB.prepare("DELETE FROM feedback WHERE id LIKE 'pa-%'").run();
    await env.DB.prepare("DELETE FROM feedback_followups WHERE id LIKE 'pa-%'").run();
    await env.DB.prepare("DELETE FROM feedback_images WHERE feedback_id LIKE 'pa-%'").run();
    await env.DB.prepare("DELETE FROM feedback_followup_images WHERE followup_id LIKE 'pa-%'").run();
  });
});
