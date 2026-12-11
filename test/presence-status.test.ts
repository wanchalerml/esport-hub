/** #presence-status (superapp-66): จุดเขียวออนไลน์ — แหล่งเดียว last_seen_at · ความเป็นส่วนตัว · เขียน D1 ≤ 1 ครั้ง/60 วิ เฉพาะหน้าอยู่บนจอ */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { HubServerMsg } from "../src/realtime/user-hub";
import { presenceOf, showsOnline, touchSeen } from "../src/server/services/presence";
import { listChats } from "../src/server/services/chats";
import { listFriends } from "../src/server/services/friends";
import { createGroupDm, groupMembers, startDm } from "../src/server/services/dm";
import { myProfileSettings, setPrivacy } from "../src/server/services/profile-settings";
import { isOnline, ONLINE_MS } from "../src/lib/presence";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const db = () => env.DB;
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await db().prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
const seenRow = async (id: string) => (await db().prepare("SELECT last_seen_at FROM profiles WHERE id = ?").bind(id).first<{ last_seen_at: number | null }>())!.last_seen_at;
const setSeen = (id: string, at: number) => db().prepare("UPDATE profiles SET last_seen_at = ? WHERE id = ?").bind(at, id).run();
const adult = () => mkUser({ birth: birthForAge(30), zone: "la" });

describe("#presence-status ใครเห็นใคร", () => {
  it("เพื่อนผู้ใหญ่ 2 คน → เห็นเห็นล่าสุดของกันและกัน · ออนไลน์ = ≤ 2 นาที", async () => {
    const [a, b] = [await adult(), await adult()];
    await befriend(a, b);
    const now = Date.now();
    await setSeen(b, now - 30_000);
    const m = await presenceOf(ctxOf(a), [b]);
    expect(m.get(b)).toBe(now - 30_000);
    expect(isOnline(m.get(b), now)).toBe(true);
    expect(isOnline(now - ONLINE_MS - 1, now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
  });

  it("ไม่ใช่เพื่อน → ไม่เห็น (แม้มีห้อง DM / อยู่กลุ่มเดียวกัน)", async () => {
    const [a, b] = [await adult(), await adult()];
    await db().prepare("UPDATE profiles SET allow_stranger_dm = 1 WHERE id = ?").bind(b).run();
    await startDm(ctxOf(a), b);
    await setSeen(b, Date.now());
    expect((await presenceOf(ctxOf(a), [b])).has(b)).toBe(false);
    const chat = (await listChats(ctxOf(a))).find((c) => c.kind === "dm");
    expect(chat?.seen_at).toBeNull();
  });

  it("บล็อก (ฝั่งใดก็ได้) → ไม่เห็น", async () => {
    const [a, b] = [await adult(), await adult()];
    await befriend(a, b);
    await setSeen(b, Date.now());
    await db().prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 0)").bind(b, a).run();
    expect((await presenceOf(ctxOf(a), [b])).has(b)).toBe(false);
    expect((await presenceOf(ctxOf(b), [a])).has(a)).toBe(false);
  });

  it("อีกฝ่ายซ่อน → ไม่เห็น · ซ่อนของตัวเอง → ไม่เห็นของคนอื่นเลย", async () => {
    const [a, b] = [await adult(), await adult()];
    await befriend(a, b);
    await setSeen(a, Date.now());
    await setSeen(b, Date.now());
    await setPrivacy(ctxOf(b), { show_online: false });
    expect((await presenceOf(ctxOf(a), [b])).has(b)).toBe(false);
    await setPrivacy(ctxOf(b), { show_online: true });
    await setPrivacy(ctxOf(a), { show_online: false });
    expect((await presenceOf(ctxOf(a), [b])).size).toBe(0); // a ซ่อน → ไม่เห็น b
    expect((await presenceOf(ctxOf(b), [a])).has(a)).toBe(false); // b ก็ไม่เห็น a
  });

  it("บัญชีเด็ก/ไม่รู้อายุ ค่าเริ่มซ่อน · เปิดเองได้ (หน้าความเป็นส่วนตัว) · ตั้งค่าอื่นไม่เปิดให้", async () => {
    const teen = await mkUser({ birth: birthForAge(15), zone: "la" });
    const unknown = await mkUser({ zone: "la" });
    await db().prepare("UPDATE profiles SET birth_date = NULL, age_group = 'unknown' WHERE id = ?").bind(unknown).run();
    const a = await adult();
    for (const k of [teen, unknown]) {
      await befriend(a, k);
      await setSeen(k, Date.now());
      expect(await showsOnline(db(), k)).toBe(false);
      expect((await presenceOf(ctxOf(a), [k])).has(k)).toBe(false);
    }
    expect((await myProfileSettings(ctxOf(teen))).show_online).toBe(false);
    await setPrivacy(ctxOf(teen), { show_playing: false }); // ตั้งค่าอื่น = ยังซ่อน
    expect(await showsOnline(db(), teen)).toBe(false);
    await setPrivacy(ctxOf(teen), { show_online: true });
    expect(await showsOnline(db(), teen)).toBe(true);
    expect((await myProfileSettings(ctxOf(teen))).show_online).toBe(true);
    expect((await presenceOf(ctxOf(a), [teen])).has(teen)).toBe(true);
    // เด็กที่ยังไม่เปิด (ค่าเริ่มซ่อน) ก็ไม่เห็นของคนอื่น
    expect((await presenceOf(ctxOf(unknown), [a])).size).toBe(0);
  });

  it("รายการเพื่อน / สมาชิกกลุ่ม / รายการแชท ใช้แหล่งเดียวกัน", async () => {
    const [a, b, c] = [await adult(), await adult(), await adult()];
    await befriend(a, b);
    await befriend(a, c);
    const now = Date.now();
    await setSeen(b, now);
    await setPrivacy(ctxOf(c), { show_online: false });
    const fr = await listFriends(ctxOf(a));
    expect(fr.find((x) => x.id === b)?.seen_at).toBe(now);
    expect(fr.find((x) => x.id === c)?.seen_at).toBeNull();
    const g = await createGroupDm(ctxOf(a), [b, c]);
    const gm = await groupMembers(ctxOf(a), g);
    expect(gm.members.find((x) => x.id === b)?.seen_at).toBe(now);
    expect(gm.members.find((x) => x.id === c)?.seen_at).toBeNull();
    await startDm(ctxOf(a), b);
    const dm = (await listChats(ctxOf(a))).find((x) => x.kind === "dm");
    expect(dm?.seen_at).toBe(now);
    expect((await listChats(ctxOf(a))).find((x) => x.kind === "group")?.seen_at).toBeNull();
  });

  it("ข้อมูลอายุไม่หลุด: presenceOf คืนแค่เวลา", async () => {
    const [a, b] = [await adult(), await adult()];
    await befriend(a, b);
    await setSeen(b, 1);
    expect([...(await presenceOf(ctxOf(a), [b])).entries()]).toEqual([[b, 1]]);
  });
});

describe("#presence-status การเขียน D1", () => {
  it("touchSeen ≤ 1 ครั้ง/60 วิ/คน", async () => {
    const a = await adult();
    const t0 = 1_000_000_000_000;
    await touchSeen(db(), a, t0);
    expect(await seenRow(a)).toBe(t0);
    await touchSeen(db(), a, t0 + 59_000);
    expect(await seenRow(a)).toBe(t0); // ภายใน 60 วิ = ไม่เขียน
    await touchSeen(db(), a, t0 + 61_000);
    expect(await seenRow(a)).toBe(t0 + 61_000);
  });

  async function hub(uid: string, away = false) {
    const s = await createSession(ctxOf(uid), uid);
    const res = await SELF.fetch(`${ORIGIN}/api/hub${away ? "?away=1" : ""}`, { headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, Upgrade: "websocket" } });
    const ws = res.webSocket!;
    ws.accept();
    const msgs: HubServerMsg[] = [];
    ws.addEventListener("message", (e) => msgs.push(JSON.parse(e.data as string)));
    for (let i = 0; i < 300 && !msgs.some((m) => m.t === "hello"); i++) await new Promise((r) => setTimeout(r, 10));
    return ws;
  }
  const settle = () => new Promise((r) => setTimeout(r, 150));

  it("เปิดแอปเบื้องหลัง (away) = ไม่เขียน · บนจอ = เขียน · \"here\" ตอนซ่อน = ไม่เขียน", async () => {
    const a = await adult();
    const w1 = await hub(a, true);
    expect(await seenRow(a)).toBeNull();
    w1.send(JSON.stringify({ t: "vis", hidden: true }));
    await settle();
    expect(await seenRow(a)).toBeNull();
    w1.send(JSON.stringify({ t: "vis", hidden: false })); // กลับมาบนจอ
    await settle();
    expect(await seenRow(a)).toBeGreaterThan(Date.now() - 5_000);
    w1.close();
  });

  it("\"here\" ซ้ำภายใน 60 วิ = ไม่เขียนเพิ่ม · เก่ากว่า 60 วิ = เขียน", async () => {
    const a = await adult();
    const w = await hub(a);
    const first = await seenRow(a);
    expect(first).toBeGreaterThan(Date.now() - 5_000);
    w.send('{"t":"here"}');
    await settle();
    expect(await seenRow(a)).toBe(first);
    await setSeen(a, Date.now() - 61_000);
    w.send('{"t":"here"}');
    await settle();
    expect(await seenRow(a)).toBeGreaterThan(Date.now() - 5_000);
    w.close();
  });
});
