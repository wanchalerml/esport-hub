/** #name-tap-dm (Kelvin 17:56 11 ธ.ค.): แตะชื่อผู้ส่งในห้องกลุ่ม → DM ทันที · เคารพกติกา DM เดิม · ไม่สร้างห้องเปล่า */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { nameTapTarget, startDm } from "../src/server/services/dm";
import { safeFromRoom } from "../src/lib/room-from";
import { appModeScript } from "../src/lib/app-mode";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const db = () => env.DB;
async function shareServer(a: string, b: string) {
  const sid = crypto.randomUUID();
  const now = Date.now();
  await db().prepare("INSERT INTO servers (id, name, owner_id, country_zone, created_at) VALUES (?, 'SS', ?, 'th', ?)").bind(sid, a, now).run();
  for (const [u, role] of [[a, "owner"], [b, "member"]]) await db().prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").bind(sid, u, role, now).run();
}
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await db().prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)").bind(x, y, Date.now()).run();
}
const openDm = (u: string) => db().prepare("UPDATE profiles SET allow_stranger_dm = 1 WHERE id = ?").bind(u).run();
const threads = async (a: string, b: string) => (await db().prepare("SELECT count(*) AS n FROM dm_threads WHERE pair_key = ?").bind([a, b].sort().join(":")).first<{ n: number }>())!.n;

describe("#name-tap-dm ปลายทางเมื่อแตะชื่อ", () => {
  it("ผู้ใหญ่ 2 คน อีกฝ่ายเปิดรับ DM · ยังไม่มีห้อง → draft (ไม่สร้างห้อง) · มีห้องแล้ว → ห้องเดิม", async () => {
    const a = await mkUser({ birth: birthForAge(30), zone: "vn" });
    const b = await mkUser({ birth: birthForAge(30), zone: "vn" });
    await shareServer(a, b);
    await openDm(b);
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "draft" });
    expect(await threads(a, b)).toBe(0);
    const id = await startDm(ctxOf(a), b);
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "room", id });
    expect(await nameTapTarget(ctxOf(b), a)).toEqual({ kind: "room", id });
  });

  it("ชื่อตัวเอง = self", async () => {
    const a = await mkUser();
    expect(await nameTapTarget(ctxOf(a), a)).toEqual({ kind: "self" });
  });

  it("ปิดรับ DM (อยู่เซิร์ฟเวอร์เดียวกัน ไม่ใช่เพื่อน) → โปรไฟล์ · เป็นเพื่อนแล้ว → draft", async () => {
    const a = await mkUser({ birth: birthForAge(30), zone: "vn" });
    const b = await mkUser({ birth: birthForAge(30), zone: "vn" });
    await shareServer(a, b);
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "profile" });
    await befriend(a, b);
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "draft" });
  });

  it("เด็กกับคนที่ไม่ใช่เพื่อน → โปรไฟล์ ทั้งสองทิศ (แม้อยู่เซิร์ฟเวอร์เดียวกัน + ผู้ใหญ่เปิดรับ DM) · ไม่สร้างห้อง", async () => {
    const adult = await mkUser({ birth: birthForAge(30), zone: "vn" });
    const teen = await mkUser({ birth: birthForAge(15), zone: "vn" });
    await shareServer(adult, teen);
    await openDm(adult);
    expect(await nameTapTarget(ctxOf(adult), teen)).toEqual({ kind: "profile" });
    expect(await nameTapTarget(ctxOf(teen), adult)).toEqual({ kind: "profile" });
    expect(await threads(adult, teen)).toBe(0);
    await befriend(adult, teen);
    expect(await nameTapTarget(ctxOf(teen), adult)).toEqual({ kind: "draft" });
  });

  it("ไม่รู้อายุ = ถือเป็นผู้เยาว์ → โปรไฟล์ (ไม่ถามวันเกิดจากการแตะชื่อ)", async () => {
    const a = await mkUser({ zone: "vn" });
    await db().prepare("UPDATE profiles SET birth_date = NULL, age_group = 'unknown' WHERE id = ?").bind(a).run();
    const b = await mkUser({ birth: birthForAge(30), zone: "vn" });
    await shareServer(a, b);
    await openDm(b);
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "profile" });
  });

  it("บล็อก (ฝั่งใดก็ได้) → โปรไฟล์ แม้มีห้องเดิมหรือเป็นเพื่อน", async () => {
    const a = await mkUser({ birth: birthForAge(30), zone: "vn" });
    const b = await mkUser({ birth: birthForAge(30), zone: "vn" });
    await befriend(a, b);
    await startDm(ctxOf(a), b);
    await db().prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").bind(b, a, Date.now()).run();
    expect(await nameTapTarget(ctxOf(a), b)).toEqual({ kind: "profile" });
    expect(await nameTapTarget(ctxOf(b), a)).toEqual({ kind: "profile" });
  });

  it("ผู้ใช้ไม่มีอยู่ = not_found", async () => {
    const a = await mkUser();
    await expect(nameTapTarget(ctxOf(a), crypto.randomUUID())).rejects.toEqual(expect.objectContaining({ code: "not_found" }));
  });
});

describe("#name-tap-dm ?from + หัวหน้าเว็บ", () => {
  it("รับเฉพาะรูปแบบห้องจริง (กัน open redirect)", () => {
    const id = crypto.randomUUID();
    expect(safeFromRoom(`channel:${id}`)).toBe(`channel:${id}`);
    expect(safeFromRoom(`dm:${id}`)).toBe(`dm:${id}`);
    for (const bad of ["https://evil.test", `//evil.test`, `channel:${id}/../x`, "channel:abc", undefined, ["x"]]) expect(safeFromRoom(bad as string)).toBeNull();
  });

  it("หน้าร่าง /chat/dm/* ซ่อนแถบ shell บนมือถือเหมือนห้อง", () => {
    expect(appModeScript({ shell: "https://app.aaiixz.com", navSrc: "https://app.aaiixz.com/_shell/nav.js", earlyCss: "https://app.aaiixz.com/_shell/nav-early.css", tokensCss: "https://app.aaiixz.com/_shell/tokens.css", sso: true })).toContain('p.indexOf("/chat/dm/")===0');
  });
});
