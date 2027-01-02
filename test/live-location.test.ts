/** #live-location · #live-arrive (issue #284): เซิร์ฟเวอร์ตัดสินสิทธิ์/เวลา · จบแล้วไม่มีพิกัดเหลือ · ไม่มีพิกัดใน D1/push */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/server/env";
import { createSession } from "../src/server/auth/session";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import { unfriend } from "../src/server/services/friends";
import { kickUser } from "../src/server/hub";
import { messagePush } from "../src/server/services/push";
import { exportMyData } from "../src/server/services/privacy";
import * as S from "../src/server/services/servers";
import type { LivePoint, Message, ServerMsg } from "../src/realtime/protocol";
import type { HubLive } from "../src/realtime/user-hub";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const sw = env as unknown as Env;
beforeEach(() => void (sw.LIVE_LOCATION_ENABLED = "1"));
afterEach(() => void delete sw.LIVE_LOCATION_ENABLED);

const P = { lat: 17.97512, lng: 102.63321, acc: 12 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const roomStub = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
const hubStub = (uid: string) => env.USER_HUB!.get(env.USER_HUB!.idFromName(uid));

async function until(f: () => unknown, why: string) {
  for (let i = 0; i < 300; i++) {
    if (await f()) return;
    await sleep(10);
  }
  throw new Error(`timeout: ${why}`);
}
async function mkClient(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  const headers = { Cookie: `__Host-eh_sid=${s.token}; __Host-eh_csrf=${s.csrf}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
  const open = async (path: string) => {
    const res = await SELF.fetch(ORIGIN + path, { headers: { ...headers, Upgrade: "websocket" } });
    const ws = res.webSocket;
    if (!ws) return { status: res.status, msgs: [] as unknown[], send: () => {}, close: () => {} };
    const msgs: unknown[] = [];
    ws.accept();
    ws.addEventListener("message", (e) => void msgs.push(JSON.parse(e.data as string)));
    await until(() => msgs.length, "hello");
    return { status: 101, msgs, send: (m: unknown) => ws.send(JSON.stringify(m)), close: () => ws.close() };
  };
  return {
    uid,
    room: async (r: string) => {
      const c = await open(`/api/rt/${encodeURIComponent(r)}`);
      const msgs = c.msgs as ServerMsg[];
      return { ...c, msgs, points: () => msgs.flatMap((m) => (m.t === "live" ? [m.live] : [])), hello: () => msgs.find((m) => m.t === "hello") as Extract<ServerMsg, { t: "hello" }>, updates: () => msgs.flatMap((m) => (m.t === "update" ? [m.message] : [])), texts: () => msgs.flatMap((m) => (m.t === "message" ? [m.message] : [])) };
    },
    hub: async () => {
      const c = await open("/api/hub");
      return { ...c, live: () => (c.msgs as { t: string; live: HubLive | null }[]).filter((m) => m.t === "live").map((m) => m.live) };
    },
    async api(method: string, path: string, body?: unknown) {
      const r = await SELF.fetch(ORIGIN + path, { method, headers: { ...headers, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, data: (await r.json().catch(() => ({}))) as { id: string; error?: string; sent?: boolean; left: number } };
    },
  };
}
type Opt = { birth?: string | null };
async function pair(oa: Opt = {}, ob: Opt = {}, friends = true) {
  const a = await mkUser();
  const b = await mkUser();
  const server = await S.createServer(ctxOf(a), { name: "Live srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  if (!friends) await env.DB.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(lo, hi).run();
  for (const [id, o] of [[a, oa], [b, ob]] as const) if (o.birth !== undefined) await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(o.birth, id).run();
  return { a, b, room, A: await mkClient(a), B: await mkClient(b) };
}
type Cli = Awaited<ReturnType<typeof mkClient>>;
const start = (c: Cli, room: string, more: object = {}) => c.api("POST", `/api/rooms/${encodeURIComponent(room)}/live`, { minutes: 15, p: P, nonce: crypto.randomUUID(), ...more });
const rows = (room: string) => runInDurableObject(roomStub(room), (_o, st) => st.storage.sql.exec("SELECT * FROM live").toArray());
/** เลื่อนเวลาของจุดล่าสุด/เวลาหมดในห้อง (แทนการรอจริง) */
const shift = (room: string, set: string, ...v: (string | number)[]) => runInDurableObject(roomStub(room), (_o, st) => void st.storage.sql.exec(`UPDATE live SET ${set}`, ...v));
/** ทุกตารางของ DO ห้อง + hub ต้องไม่มีพิกัดเหลือ */
async function noCoords(room: string, ...uids: string[]) {
  const dump = (_o: unknown, st: DurableObjectState) =>
    JSON.stringify(
      st.storage.sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'")
        .toArray()
        .map((t) => st.storage.sql.exec(`SELECT * FROM "${t.name}"`).toArray()),
    );
  const all = [await runInDurableObject(roomStub(room), dump)];
  for (const u of uids) all.push(await runInDurableObject(hubStub(u), dump));
  for (const s of all) expect(s).not.toMatch(/17\.97|102\.63|17\.98|102\.64/);
}
const liveMsg = async (room: string, id: string) => (await runInDurableObject(roomStub(room), (o) => (o as unknown as { getMessage(i: string, r: boolean): Promise<Message> }).getMessage(id, true))) as Message;

describe("#live-location เริ่ม", () => {
  it("เพื่อนกัน ผู้ใหญ่ทั้งคู่: การ์ดไม่มีพิกัด · จุดมาแยก · แถบขึ้นที่ hub ของคนแชร์", async () => {
    const { room, A, B } = await pair();
    const [rb, ha, hb] = [await B.room(room), await A.hub(), await B.hub()];
    const r = await start(A, room);
    expect(r.status).toBe(201);
    await until(() => rb.points().length, "point");
    const card = rb.texts()[0];
    expect(card).toMatchObject({ id: r.data.id, content: null, live: { until: expect.any(Number) } });
    expect(JSON.stringify(card)).not.toContain("17.97");
    expect(rb.points()[0]).toMatchObject({ id: r.data.id, p: P });
    expect(rb.points()[0].dest).toBeUndefined();
    await until(() => ha.live().at(-1)?.id === r.data.id, "bar");
    expect(ha.live().at(-1)).toMatchObject({ room, left: expect.any(Number) });
    expect(hb.live().at(-1)).toBeNull();
    expect(JSON.stringify(ha.msgs)).not.toContain("17.97");
    // D1 ทั้งฐานไม่มีพิกัด
    const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all<{ name: string }>()).results;
    for (const t of tables) expect(JSON.stringify((await env.DB.prepare(`SELECT * FROM "${t.name}"`).all()).results), t.name).not.toMatch(/17\.975|102\.633/);
  });

  it("สวิตช์ปิด = 403 และไม่มีแถว", async () => {
    sw.LIVE_LOCATION_ENABLED = "0";
    const { room, A } = await pair();
    expect(await start(A, room)).toMatchObject({ status: 403, data: { error: "live_unavailable" } });
    expect(await rows(room)).toHaveLength(0);
  });

  it("ไม่ใช่เพื่อน · อีกฝั่งเยาว์ · อีกฝั่งไม่บอกวันเกิด · ตัวเองเยาว์ = ข้อความกลางเดียวกัน", async () => {
    const cases: [Opt, Opt, boolean][] = [
      [{}, {}, false],
      [{}, { birth: birthForAge(15) }, true],
      [{}, { birth: null }, true],
      [{ birth: birthForAge(16) }, {}, true],
    ];
    for (const [oa, ob, fr] of cases) {
      const { room, A } = await pair(oa, ob, fr);
      expect(await start(A, room), JSON.stringify([oa, ob, fr])).toMatchObject({ status: 403, data: { error: "live_unavailable" } });
      expect(await rows(room)).toHaveLength(0);
    }
  });

  it("ตัวเองยังไม่บอกวันเกิด = age_required (แผ่นถามวันเกิดเดิม)", async () => {
    const { room, A } = await pair({ birth: null });
    expect(await start(A, room)).toMatchObject({ status: 403, data: { error: "age_required" } });
  });

  it("เวลา/พิกัดผิด = ไม่รับ · กลุ่มและห้องเซิร์ฟเวอร์ = ไม่รับ", async () => {
    const { a, b, room, A } = await pair();
    for (const minutes of [0, 30, 1e9, "60", null]) expect((await start(A, room, { minutes })).status).toBe(422);
    expect((await start(A, room, { p: { lat: 200, lng: 1, acc: 5 } })).status).toBe(422);
    expect((await start(A, room, { p: null })).status).toBe(422);
    const g = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO dm_threads (id, is_group, created_by, created_at) VALUES (?, 1, ?, 0)").bind(g, a),
      ...[a, b].map((x) => env.DB.prepare("INSERT INTO dm_members (thread_id, user_id, joined_at) VALUES (?, ?, 0)").bind(g, x)),
    ]);
    expect(await start(A, `dm:${g}`)).toMatchObject({ status: 403, data: { error: "live_unavailable" } });
    expect(await rows(room)).toHaveLength(0);
  });

  it("คนนอกเริ่ม/อ่านไม่ได้", async () => {
    const { room, A } = await pair();
    await start(A, room);
    const C = await mkClient(await mkUser());
    expect((await start(C, room)).status).toBe(403);
    const rc = await C.room(room);
    expect(JSON.stringify(rc.msgs)).not.toContain("17.97");
  });

  it("กดซ้ำ nonce เดิม = ชุดเดิม · เริ่มอันที่ 2 (ทุกห้อง) = live_busy", async () => {
    const { a, room, A } = await pair();
    const nonce = crypto.randomUUID();
    const [x, y] = [await start(A, room, { nonce }), await start(A, room, { nonce })];
    expect(y.data.id).toBe(x.data.id);
    expect(await start(A, room)).toMatchObject({ status: 409, data: { error: "live_busy" } });
    const c = await mkUser();
    const [lo, hi] = a < c ? [a, c] : [c, a];
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
    const srv = await S.createServer(ctxOf(a), { name: "x2", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(c), srv);
    expect(await start(A, `dm:${await startDm(ctxOf(a), c)}`)).toMatchObject({ status: 409 });
    expect(await rows(room)).toHaveLength(1);
  });
});

describe("#live-location อัปเดต", () => {
  it("เขียนทับจุดเดียว · ถี่เกินทิ้ง · ทางห้องและทาง hub · คนอื่นส่งแทนไม่ได้", async () => {
    const { room, A, B } = await pair();
    const [ra, rb, ha] = [await A.room(room), await B.room(room), await A.hub()];
    const { id } = (await start(A, room)).data;
    await until(() => rb.points().length === 1, "first");
    const p2 = { lat: 17.98, lng: 102.64, acc: 9 };
    ra.send({ t: "live", id, p: p2 }); // ถี่เกิน
    await sleep(60);
    expect(rb.points()).toHaveLength(1);
    await shift(room, "at = at - 20000");
    rb.send({ t: "live", id, p: { ...p2, lat: 1 } }); // อีกฝั่งปลอมจุด
    await sleep(60);
    expect(rb.points()).toHaveLength(1);
    ra.send({ t: "live", id, p: p2 });
    await until(() => rb.points().length === 2, "via room");
    expect(rb.points()[1].p).toEqual(p2);
    await shift(room, "at = at - 20000");
    ha.send({ t: "live", id, p: P });
    await until(() => rb.points().length === 3, "via hub");
    const r = await rows(room);
    expect(r).toHaveLength(1);
    expect(JSON.parse(String(r[0].p))).toEqual(P);
  });

  it("ต่อใหม่: ได้จุดล่าสุด + อายุจริง · เงียบนานก็บอกอายุจริง", async () => {
    const { room, A, B } = await pair();
    const { id } = (await start(A, room)).data;
    await shift(room, "at = at - 180000");
    const h = (await B.room(room)).hello();
    expect(h.live).toHaveLength(1);
    expect(h.live![0]).toMatchObject({ id, p: P });
    expect(h.live![0].age).toBeGreaterThan(179_000);
    expect(JSON.stringify(h.history)).not.toContain("17.97");
  });

  it("อีกฝั่งกลายเป็นไม่เข้าเงื่อนไขระหว่างแชร์ = จบที่อัปเดตถัดไป", async () => {
    const { a, b, room, A } = await pair();
    const ra = await A.room(room);
    const { id } = (await start(A, room)).data;
    await env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(b).run();
    await shift(room, "at = at - 20000");
    ra.send({ t: "live", id, p: P });
    await until(async () => !(await rows(room)).length, "ended");
    await noCoords(room, a, b);
  });

  it("ปิดสวิตช์ระหว่างแชร์ = จบตอนเปิดห้อง ไม่ส่งพิกัด", async () => {
    const { room, A, B } = await pair();
    await start(A, room);
    sw.LIVE_LOCATION_ENABLED = "0";
    expect((await B.room(room)).hello().live).toBeUndefined();
    expect(await rows(room)).toHaveLength(0);
  });
});

describe("#live-location จบ = ลบพิกัดจริง", () => {
  const ends: [string, (x: Awaited<ReturnType<typeof pair>>, id: string) => Promise<unknown>][] = [
    ["กดหยุด", ({ A, room }, id) => A.api("DELETE", `/api/rooms/${encodeURIComponent(room)}/live/${id}`)],
    ["เลิกเป็นเพื่อน (คนแชร์)", ({ a, b }) => unfriend(ctxOf(a), b)],
    ["เลิกเป็นเพื่อน (คนดู)", ({ a, b }) => unfriend(ctxOf(b), a)],
    ["คนดูบล็อก", ({ a, b }) => blockUser(ctxOf(b), a)],
    ["คนแชร์บล็อก", ({ a, b }) => blockUser(ctxOf(a), b)],
    ["ออกจากระบบ/ระงับบัญชี", ({ a }) => kickUser(sw, a)],
    ["ลบการ์ด", ({ a, room }, id) => runInDurableObject(roomStub(room), (o) => (o as unknown as { hideMessage(i: string, u: string, adm: boolean): Promise<unknown> }).hideMessage(id, a, false))],
  ];
  for (const [name, end] of ends)
    it(name, async () => {
      const x = await pair();
      const ha = await x.A.hub();
      const { id } = (await start(x.A, x.room)).data;
      await until(() => ha.live().at(-1)?.id === id, "bar");
      await end(x, id);
      expect(await rows(x.room)).toHaveLength(0);
      await noCoords(x.room, x.a, x.b);
      expect(await runInDurableObject(hubStub(x.a), (_o, st) => st.storage.sql.exec("SELECT * FROM live").toArray())).toHaveLength(0);
      if (name === "กดหยุด") {
        expect((await liveMsg(x.room, id)).live).toMatchObject({ end: expect.any(Number) });
        await until(() => ha.live().at(-1) === null, "bar off");
      }
    });

  it("คนดูกดหยุดแทนไม่ได้", async () => {
    const { room, A, B } = await pair();
    const { id } = (await start(A, room)).data;
    await B.api("DELETE", `/api/rooms/${encodeURIComponent(room)}/live/${id}`);
    expect(await rows(room)).toHaveLength(1);
  });

  it("หมดเวลาระหว่าง DO หลับ: alarm ลบ · ตื่นมาเปิดห้องก่อน alarm ก็ไม่ได้พิกัด · อัปเดตช้าไม่ทำให้กลับมา", async () => {
    const { a, b, room, A, B } = await pair();
    const ra = await A.room(room);
    const { id } = (await start(A, room)).data;
    const t = await runInDurableObject(roomStub(room), (_o, st) => st.storage.getAlarm());
    expect(t).not.toBeNull();
    await shift(room, "until = ?", Date.now() - 1000);
    await runDurableObjectAlarm(roomStub(room));
    expect(await rows(room)).toHaveLength(0);
    await shift(room, "at = 0");
    ra.send({ t: "live", id, p: P });
    await sleep(60);
    expect(await rows(room)).toHaveLength(0);
    await noCoords(room, a, b);

    const x = await start(A, room);
    expect(x.status).toBe(201);
    await shift(room, "until = ?", Date.now() - 1);
    const h = (await B.room(room)).hello();
    expect(h.live).toBeUndefined();
    expect(h.history.at(-1)!.live).toMatchObject({ end: expect.any(Number) });
  });

  it("หมดเวลาแม้ช่วง D1 อ่านอย่างเดียว", async () => {
    const { room, A } = await pair();
    await start(A, room);
    await shift(room, "until = ?", Date.now() - 1000);
    (sw as unknown as Record<string, string>).D1_READONLY = "1";
    try {
      await runDurableObjectAlarm(roomStub(room));
    } finally {
      delete (sw as unknown as Record<string, string>).D1_READONLY;
    }
    expect(await rows(room)).toHaveLength(0);
  });

  it("แก้/ส่งต่อการ์ดไม่ได้ · ดาวน์โหลดข้อมูลมีแค่เวลาเริ่ม/จบ", async () => {
    const { a, room, A } = await pair();
    const ra = await A.room(room);
    const { id } = (await start(A, room)).data;
    ra.send({ t: "edit", id, content: "x" });
    await until(() => ra.msgs.some((m) => m.t === "error"), "edit refused");
    const f = (await A.api("POST", "/api/forward", { from: room, id, to: [{ room, nonce: crypto.randomUUID() }] })) as { status: number; data: unknown };
    expect(JSON.stringify(f.data)).toContain("not_forwardable");
    const d = JSON.stringify(await exportMyData(ctxOf(a)));
    expect(d).not.toMatch(/17\.975|102\.633/);
    expect(d).toMatch(/"live":\{"start":\d+,"end":null\}/);
  });
});

describe("#live-arrive", () => {
  const arrive = (c: Cli, room: string, id: string) => c.api("POST", `/api/rooms/${encodeURIComponent(room)}/live/${id}/arrive`);
  it("ส่ง 1 ครั้งแม้ส่งซ้ำ · หยุดแชร์ + ลบพิกัดและจุดหมาย · ไม่มีพิกัดในข้อความ", async () => {
    const { a, b, room, A, B } = await pair();
    const rb = await B.room(room);
    const { id } = (await start(A, room, { dest: { lat: 17.98, lng: 102.64 } })).data;
    await until(() => rb.points().length, "point");
    expect((rb.points()[0] as LivePoint).dest).toEqual({ lat: 17.98, lng: 102.64 });
    for (let i = 0; i < 3; i++) expect((await arrive(A, room, id)).data.sent).toBe(true);
    await until(() => rb.texts().some((m) => m.live && "arrive" in m.live), "msg");
    await sleep(50);
    expect(rb.texts().filter((m) => m.live && "arrive" in m.live)).toHaveLength(1);
    await noCoords(room, a, b);
  });
  it("หมดเวลา/กดหยุดก่อนถึง = ไม่บอกว่าถึง · คนอื่นสั่งแทนไม่ได้", async () => {
    const { room, A, B } = await pair();
    const rb = await B.room(room);
    const one = (await start(A, room)).data.id;
    expect((await arrive(B, room, one)).data.sent).toBe(false);
    expect(await rows(room)).toHaveLength(1);
    await shift(room, "until = ?", Date.now() - 1);
    expect((await arrive(A, room, one)).data.sent).toBe(false);
    const two = (await start(A, room)).data.id;
    await A.api("DELETE", `/api/rooms/${encodeURIComponent(room)}/live/${two}`);
    expect((await arrive(A, room, two)).data.sent).toBe(false);
    await sleep(50);
    expect(rb.texts().filter((m) => m.live && "arrive" in m.live)).toHaveLength(0);
  });
  it("ไม่เปิดให้เห็นจุดหมาย = ไม่มีใน payload ของอีกฝั่ง", async () => {
    const { room, A, B } = await pair();
    await start(A, room);
    expect(JSON.stringify((await B.room(room)).msgs)).not.toContain("dest");
  });
});

it("push: บอกแค่ว่าแชร์ตำแหน่งสด/ถึงแล้ว · ชื่อมี $& ก็ไม่เพี้ยน", () => {
  const L = { liveShare: "{name} แชร์ตำแหน่งสดกับคุณ", liveArrived: "{name} ถึงแล้ว" } as never;
  expect(messagePush("📡", "A$&").text(L, "th").body).toBe("A$& แชร์ตำแหน่งสดกับคุณ");
  expect(messagePush("🏁", "B").text(L, "th").body).toBe("B ถึงแล้ว");
  expect(messagePush("📡").ptype).toBe("location");
  expect(messagePush("\u2060📡", "B")).toMatchObject({ ptype: "text", body: "📡" }); // คนพิมพ์เอง
});

it("แถบแชร์ใน layout ฟังอย่างเดียว ไม่เปิดเส้น hub ก่อนเนื้อหน้า (เคยทำให้รายการแชทพลาดข้อความแรก)", () => {
  const src = Object.values(import.meta.glob("../src/lib/live-share.ts", { query: "?raw", import: "default", eager: true }))[0] as string;
  expect(src).toContain("listenHub(");
  expect(src).not.toContain("onHub(");
});
