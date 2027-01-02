/** #chat-video-p2p (issue #265): เซิร์ฟเวอร์ตัดสินสิทธิ์ · คนรับกดรับก่อนเสมอ · ไฟล์ไม่ผ่านเซิร์ฟเวอร์ */
import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vidSignal } from "../src/realtime/chat-room";
import { VID, type ServerMsg } from "../src/realtime/protocol";
import { createSession } from "../src/server/auth/session";
import { mediaUsage } from "../src/server/calls/meter";
import type { Env } from "../src/server/env";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const sw = env as unknown as Env;
beforeEach(() => void (sw.CHAT_VIDEO_ENABLED = "1"));
afterEach(() => {
  delete sw.CHAT_VIDEO_ENABLED;
  delete sw.DEV_TURN_URL;
  delete sw.MEDIA_DAILY_CAP_GB;
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MB = 1024 * 1024;
const offer = { type: "offer" as const, sdp: "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n" };
type Vid = Extract<ServerMsg, { t: "vid" }>;

async function user(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  const headers = { Cookie: `__Host-eh_sid=${s.token}; __Host-eh_csrf=${s.csrf}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
  return {
    http: async (method: string, path: string, body?: unknown) => {
      const r = await SELF.fetch(`${ORIGIN}${path}`, { method, headers: { ...headers, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    },
    ws: async (room: string) => {
      const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}?cl=1`, { headers: { ...headers, Upgrade: "websocket" } });
      const ws = res.webSocket!;
      const msgs: ServerMsg[] = [];
      ws.accept();
      ws.addEventListener("message", (e) => void msgs.push(JSON.parse(e.data as string)));
      const vids = () => msgs.filter((m): m is Vid => m.t === "vid");
      const until = async <T>(f: () => T | undefined, what: string): Promise<T> => {
        for (let i = 0; i < 300; i++) {
          const x = f();
          if (x) return x;
          await sleep(10);
        }
        throw new Error(`no ${what}: ${JSON.stringify(vids())}`);
      };
      await until(() => msgs.find((m) => m.t === "hello"), "hello");
      return { ws, msgs, vids, send: (m: unknown) => ws.send(JSON.stringify(m)), got: (op: Vid["op"]) => until(() => vids().find((m) => m.op === op), op), line: () => until(() => msgs.flatMap((m) => (m.t === "message" && m.message.vid ? [m.message] : []))[0], "line") };
    },
  };
}
const befriend = (a: string, b: string) => env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(...[a, b].sort()).run();
const birth = (id: string, d: string | null, zone = "th") => env.DB.prepare("UPDATE profiles SET birth_date = ?, country_zone = ? WHERE id = ?").bind(d, zone, id).run();
async function pair(opts: { friends?: boolean; here?: boolean } = {}) {
  const [a, b] = [await mkUser(), await mkUser()];
  const server = await S.createServer(ctxOf(a), { name: "Vid srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  if (opts.friends !== false) await befriend(a, b);
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  const [ua, ub] = [await user(a), await user(b)];
  const A = await ua.ws(room);
  const B = opts.here === false ? null! : await ub.ws(room);
  const id = crypto.randomUUID();
  const ask = (o: Record<string, unknown> = {}, who = ua) => who.http("POST", `/api/rooms/${encodeURIComponent(room)}/video`, { id, size: 5 * MB, type: "video/mp4", ...o });
  const ice = (who = ua) => who.http("GET", `/api/rooms/${encodeURIComponent(room)}/video/${id}/ice`);
  return { a, b, room, ua, ub, A, B, id, ask, ice };
}
const stub = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
const tweak = (room: string, p: Record<string, unknown>) =>
  runInDurableObject(stub(room), (o) => {
    const x = o as unknown as { getVid(): object; setVid(v: unknown): void };
    x.setVid({ ...x.getVid(), ...p });
  });
const log = (room: string) => runInDurableObject(stub(room), (_o, st) => st.storage.sql.exec("SELECT from_id, to_id, size, relay, result FROM vid_log").toArray());
const code = (r: { status: number; body: Record<string, unknown> }) => [r.status, r.body.error];

describe("#chat-video-p2p เส้นทางปกติ", () => {
  it("เสนอ → รับ → สัญญาณส่งต่อ → ครบ = บรรทัดเดียว ไม่มีชื่อไฟล์/ขนาด + บันทึกเหตุการณ์", async () => {
    const p = await pair();
    expect((await p.ask()).status).toBe(201);
    expect(await p.B.got("offer")).toMatchObject({ id: p.id, from: p.a, size: 5 * MB, type: "video/mp4" });
    // ก่อนกดรับ: ไม่ให้เส้นทาง ICE และไม่ส่งต่อ SDP
    expect(code(await p.ice())).toEqual([403, "vid_unavailable"]);
    p.A.send({ t: "vid", id: p.id, op: "signal", data: { sdp: offer } });
    await sleep(50);
    expect(p.B.vids().some((m) => m.op === "signal")).toBe(false);
    p.B.send({ t: "vid", id: p.id, op: "accept" });
    await p.A.got("go");
    expect(await p.B.got("go")).toMatchObject({ mine: true });
    for (const w of [p.ua, p.ub]) expect((await p.ice(w)).status).toBe(200);
    p.A.send({ t: "vid", id: p.id, op: "signal", data: { sdp: offer, name: "secret.mp4" } });
    expect(await p.B.got("signal")).toEqual({ t: "vid", id: p.id, op: "signal", data: { sdp: offer } });
    p.A.send({ t: "vid", id: p.id, op: "done" }); // คนส่งบอกว่าครบเองไม่ได้
    await sleep(50);
    expect(p.A.vids().some((m) => m.op === "end")).toBe(false);
    p.B.send({ t: "vid", id: p.id, op: "done" });
    expect(await p.A.got("end")).toMatchObject({ ok: true });
    const line = await p.B.line();
    expect(line).toMatchObject({ vid: { ok: true }, author_id: p.a, content: null, attachments: [] });
    expect(JSON.stringify(line)).not.toMatch(/mp4|secret|5242880/);
    expect(await log(p.room)).toEqual([{ from_id: p.a, to_id: p.b, size: 5 * MB, relay: 0, result: "ok" }]);
    expect(code(await p.ice())).toEqual([403, "vid_unavailable"]);
  });

  it("คนที่ 3 · ห้องกลุ่ม = ไม่ได้", async () => {
    const p = await pair();
    const c = await user(await mkUser());
    expect((await p.ask({}, c)).status).toBe(403);
    await p.ask();
    p.B.send({ t: "vid", id: p.id, op: "accept" });
    await p.A.got("go");
    expect((await p.ice(c)).status).toBe(403);
    await env.DB.prepare("UPDATE dm_threads SET is_group = 1, pair_key = NULL WHERE id = ?").bind(p.room.slice(3)).run();
    p.A.send({ t: "vid", id: p.id, op: "cancel" });
    await p.B.got("end");
    expect(code(await p.ask({ id: crypto.randomUUID() }))).toEqual([403, "vid_unavailable"]);
  });
});

describe("#chat-video-p2p ใครใช้ได้ (ยิง API ตรง)", () => {
  const no = [403, "vid_unavailable"];
  it("สวิตช์ปิด · ไม่ใช่เพื่อน · บล็อก = คำเดียวกัน คนรับไม่เห็นอะไร", async () => {
    const p = await pair({ friends: false });
    expect(code(await p.ask())).toEqual(no);
    await befriend(p.a, p.b);
    sw.CHAT_VIDEO_ENABLED = "0";
    expect(code(await p.ask())).toEqual(no);
    sw.CHAT_VIDEO_ENABLED = "1";
    await blockUser(ctxOf(p.b), p.a);
    expect((await p.ask()).status).toBe(403);
    expect(p.B.vids()).toEqual([]);
  });

  it("คนรับไทย 19 / อายุ 17 = คำกลาง ๆ · ไม่มีวันเกิด = คำเดียวกัน แต่คนรับเห็นทางยืนยันของตัวเอง", async () => {
    const p = await pair();
    await birth(p.b, birthForAge(19));
    expect(code(await p.ask())).toEqual(no);
    await birth(p.b, birthForAge(17), "global");
    expect(code(await p.ask())).toEqual(no);
    expect(p.B.vids()).toEqual([]);
    await birth(p.b, null);
    expect(code(await p.ask())).toEqual(no);
    expect(await p.B.got("age")).toEqual({ t: "vid", id: p.id, op: "age", from: p.a });
    expect(p.A.vids()).toEqual([]);
    await birth(p.b, birthForAge(18), "global"); // นอกโซนไทย 18 = ผู้ใหญ่
    expect((await p.ask()).status).toBe(201);
  });

  it("คนส่งไม่มีวันเกิด = age_required · คนส่งไทย 18 = คำกลาง ๆ", async () => {
    const p = await pair();
    await birth(p.a, null);
    expect(code(await p.ask())).toEqual([403, "age_required"]);
    await birth(p.a, birthForAge(18));
    expect(code(await p.ask())).toEqual(no);
    expect(p.B.vids()).toEqual([]);
  });

  it("เปลี่ยนเป็นไม่มีสิทธิ์ก่อนกดรับ = ไม่เริ่ม · บล็อกระหว่างส่ง = หยุด", async () => {
    const p = await pair();
    await p.ask();
    await p.B.got("offer");
    await birth(p.b, null);
    p.B.send({ t: "vid", id: p.id, op: "accept" });
    expect(await p.A.got("end")).toMatchObject({ ok: false });
    expect([...p.A.vids(), ...p.B.vids()].some((m) => m.op === "go")).toBe(false);

    const q = await pair();
    await q.ask();
    q.B.send({ t: "vid", id: q.id, op: "accept" });
    await q.A.got("go");
    await env.DB.prepare("DELETE FROM friendships").run();
    q.B.send({ t: "vid", id: q.id, op: "stat", relay: false, bytes: 10 });
    expect(await q.A.got("end")).toMatchObject({ ok: false });
    expect((await q.B.line()).vid).toEqual({ ok: false });
  });
});

describe("#chat-video-p2p เพดานและการจบ", () => {
  it("ขนาด · ชนิด · id ผิด = ไม่รับ", async () => {
    const p = await pair();
    expect(code(await p.ask({ size: VID.MAX_BYTES + 1 }))).toEqual([422, "vid_too_large"]);
    expect(code(await p.ask({ type: "image/png" }))).toEqual([422, "vid_type"]);
    expect((await p.ask({ size: 0 })).status).toBe(422);
    expect((await p.ask({ id: "x" })).status).toBe(422);
    expect((await p.ask({ size: VID.MAX_BYTES })).status).toBe(201);
  });

  it("อีกฝั่งไม่ได้เปิดห้อง = vid_away · มีของค้าง = vid_busy · อยู่ในสาย = call_busy", async () => {
    const p = await pair({ here: false });
    expect(code(await p.ask())).toEqual([409, "vid_away"]);
    const B = await p.ub.ws(p.room);
    expect((await p.ask()).status).toBe(201);
    expect(code(await p.ask({ id: crypto.randomUUID() }, p.ub))).toEqual([409, "vid_busy"]);
    // สายเข้ามา = การส่งจบ สายไปต่อ
    p.A.send({ t: "call", action: "invite", callId: "c1", video: false });
    expect(await B.got("end")).toMatchObject({ ok: false, why: "call" });
    expect(code(await p.ask())).toEqual([409, "call_busy"]);
  });

  it("20 ครั้ง/คน/วัน", async () => {
    const p = await pair();
    await runInDurableObject(env.USER_HUB.get(env.USER_HUB.idFromName(p.a)), async (o) => {
      const h = o as unknown as { vidTake(d: string, n: number): Promise<boolean> };
      const day = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < VID.PER_DAY - 1; i++) expect(await h.vidTake(day, VID.PER_DAY)).toBe(true);
    });
    expect((await p.ask()).status).toBe(201);
    p.A.send({ t: "vid", id: p.id, op: "cancel" });
    await p.A.got("end");
    expect(code(await p.ask({ id: crypto.randomUUID() }))).toEqual([429, "vid_limit"]);
  });

  it("ปฏิเสธ = ไม่มีบรรทัดในห้อง · ยกเลิก/ไฟล์ปลอม/หมดเวลา/หลุด = บรรทัดไม่สำเร็จ", async () => {
    const d = await pair();
    await d.ask();
    d.B.send({ t: "vid", id: d.id, op: "decline" });
    expect(await d.A.got("end")).toMatchObject({ ok: false, why: "declined" });
    await sleep(50);
    expect(d.A.msgs.some((m) => m.t === "message")).toBe(false);
    expect((await log(d.room))[0]).toMatchObject({ result: "declined" });

    for (const [act, why] of [
      [(p: Awaited<ReturnType<typeof pair>>) => p.B.send({ t: "vid", id: p.id, op: "cancel" }), "cancelled"],
      [(p: Awaited<ReturnType<typeof pair>>) => p.B.send({ t: "vid", id: p.id, op: "fail", why: "bad_file" }), "bad_file"],
      [async (p: Awaited<ReturnType<typeof pair>>) => (await tweak(p.room, { until: Date.now() - 1 }), await runDurableObjectAlarm(stub(p.room))), "timeout"],
      [async (p: Awaited<ReturnType<typeof pair>>) => (p.B.ws.close(1000), await sleep(100), await tweak(p.room, { gone: Date.now() - 1 }), await runDurableObjectAlarm(stub(p.room))), "away"],
    ] as const) {
      const p = await pair();
      await p.ask();
      p.B.send({ t: "vid", id: p.id, op: "accept" });
      await p.A.got("go");
      await act(p);
      expect(await p.A.got("end")).toMatchObject({ ok: false, why });
      expect((await p.A.line()).vid).toEqual({ ok: false });
    }
  });

  it("หลุดแล้วกลับทัน = ส่งต่อได้ · คนรับเปิดห้องใหม่ตอนยังไม่ตอบ = เห็นแผ่นถามอีกครั้ง", async () => {
    const p = await pair();
    await p.ask();
    await p.B.got("offer");
    p.B.ws.close(1000);
    await sleep(100);
    const B = await p.ub.ws(p.room);
    await B.got("offer");
    B.send({ t: "vid", id: p.id, op: "accept" });
    await p.A.got("go");
    expect(await runInDurableObject(stub(p.room), (o) => (o as unknown as { getVid(): { gone?: number } }).getVid().gone)).toBeUndefined();
    B.send({ t: "vid", id: p.id, op: "done" });
    expect(await p.A.got("end")).toMatchObject({ ok: true });
  });

  it("ผ่าน TURN = นับเข้า turn_est ไม่เกินขนาดไฟล์ · ใช้ถึง 80% = ไม่ให้ TURN กับวิดีโอ", async () => {
    const p = await pair();
    sw.DEV_TURN_URL = "turn:127.0.0.1:3478";
    const before = (await mediaUsage(env as unknown as Env)).turn;
    await p.ask();
    p.B.send({ t: "vid", id: p.id, op: "accept" });
    await p.A.got("go");
    expect(JSON.stringify((await p.ice()).body)).toContain("turn:");
    p.B.send({ t: "vid", id: p.id, op: "stat", relay: true, bytes: 9e12 });
    p.B.send({ t: "vid", id: p.id, op: "cancel" });
    await p.A.got("end");
    await sleep(50);
    expect((await mediaUsage(env as unknown as Env)).turn - before).toBe(5 * MB);
    sw.MEDIA_DAILY_CAP_GB = String((before + 5 * MB) / 1e9 / 0.8 - 0.0001);
    const id = crypto.randomUUID();
    await p.ask({ id });
    p.B.send({ t: "vid", id, op: "accept" });
    await sleep(100);
    const ice = await p.ua.http("GET", `/api/rooms/${encodeURIComponent(p.room)}/video/${id}/ice`);
    expect(ice).toMatchObject({ status: 200, body: { turn: false } });
    expect(JSON.stringify(ice.body)).not.toContain("turn:");
  });

  it("เหตุการณ์: super admin อ่านได้ + จด audit · คนอื่นไม่ได้ · เกินเวลาเก็บ = ลบ", async () => {
    const p = await pair();
    await p.ask();
    p.B.send({ t: "vid", id: p.id, op: "decline" });
    await p.A.got("end");
    const path = `/api/admin/video-events?room=${encodeURIComponent(p.room)}`;
    expect((await p.ua.http("GET", path)).status).toBe(403);
    await env.DB.prepare("INSERT INTO app_admins (user_id, created_at, is_super) VALUES (?, 0, 1)").bind(p.a).run();
    expect((await p.ua.http("GET", path)).body).toMatchObject([{ from_id: p.a, to_id: p.b, result: "declined" }]);
    expect(await env.DB.prepare("SELECT action FROM admin_audit WHERE actor_id = ?").bind(p.a).first()).toEqual({ action: "video_events_export" });
    await runInDurableObject(stub(p.room), (_o, st) => void st.storage.sql.exec("UPDATE vid_log SET ended_at = ?", Date.now() - 91 * 86_400_000));
    await runDurableObjectAlarm(stub(p.room));
    expect(await log(p.room)).toEqual([]);
  });

  it("บรรทัดบันทึก: ตอบกลับ แก้ ปัก ส่งอีโมจิ ไม่ได้ · ลบได้", async () => {
    const p = await pair();
    await p.ask();
    p.B.send({ t: "vid", id: p.id, op: "accept" });
    await p.A.got("go");
    p.B.send({ t: "vid", id: p.id, op: "done" });
    const { id } = await p.A.line();
    for (const m of [{ t: "send", content: "x", reply_to: id }, { t: "edit", id, content: "x" }, { t: "pin", id, on: true }, { t: "react", id, emoji: "👍" }]) p.A.send(m);
    for (let i = 0; i < 200 && p.A.msgs.filter((m) => m.t === "error").length < 4; i++) await sleep(10);
    expect(p.A.msgs.flatMap((m) => (m.t === "error" ? [m.code] : []))).toEqual(["invalid_reply", "forbidden", "not_pinnable", "not_reactable"]);
    p.A.send({ t: "delete", id });
    for (let i = 0; i < 200 && !p.B.msgs.some((m) => m.t === "update"); i++) await sleep(10);
    expect(p.B.msgs.some((m) => m.t === "update" && m.message.deleted_at)).toBe(true);
  });
});

it("สัญญาณ: มีเสียง/ภาพ · ยาวเกิน · ชนิดแปลก = ทิ้ง", () => {
  expect(vidSignal({ sdp: offer })).toEqual({ sdp: offer });
  expect(vidSignal({ sdp: { ...offer, sdp: `${offer.sdp}m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n` } })).toBeNull();
  expect(vidSignal({ sdp: { type: "rollback", sdp: "" } })).toBeNull();
  expect(vidSignal({ sdp: { ...offer, sdp: offer.sdp + "a".repeat(30_000) } })).toBeNull();
  expect(vidSignal({ candidate: { candidate: "c".repeat(2000) } })).toBeNull();
  expect(vidSignal({ view: "off" })).toBeNull();
});
