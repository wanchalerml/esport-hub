/** #call-record (issue #280): เซิร์ฟเวอร์ตัดสินการบันทึกเสียง — ขออนุญาตทุกครั้ง · ผู้ใหญ่ทั้งคู่ · หยุดได้ทั้งสองฝั่ง */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../src/server/env";
import { createSession } from "../src/server/auth/session";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/servers";
import type { RecOp, RecState, ServerMsg } from "../src/realtime/protocol";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const sw = env as unknown as Env;
beforeEach(() => void (sw.CALL_RECORD_ENABLED = "1"));
afterEach(() => void delete sw.CALL_RECORD_ENABLED);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function connect(uid: string, room: string, q = "") {
  const s = await createSession(ctxOf(uid), uid);
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}${q}`, { headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, Upgrade: "websocket" } });
  const ws = res.webSocket!;
  const msgs: ServerMsg[] = [];
  ws.accept();
  ws.addEventListener("message", (e) => void msgs.push(JSON.parse(e.data as string)));
  const ops = () => msgs.flatMap((m) => (m.t === "call" && m.action === "rec" ? [m.op] : []));
  const c = {
    ws,
    ops,
    msgs,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    rec: (op: RecOp) => ws.send(JSON.stringify({ t: "call", action: "rec", callId: "c1", op })),
    /** รอจนได้ op นี้เป็นครั้งที่ n */
    async got(op: RecState, n = 1) {
      for (let i = 0; i < 300; i++) {
        if (ops().filter((x) => x === op).length >= n) return;
        await sleep(10);
      }
      throw new Error(`no ${op} ×${n}: ${ops().join(",")}`);
    },
    async call(action: string) {
      for (let i = 0; i < 300; i++) {
        if (msgs.some((m) => m.t === "call" && m.action === action)) return;
        await sleep(10);
      }
      throw new Error(`no ${action}`);
    },
  };
  for (let i = 0; i < 300 && !msgs.length; i++) await sleep(10);
  return c;
}
async function talk(oa: Parameters<typeof mkUser>[0] = {}, ob: Parameters<typeof mkUser>[0] = {}) {
  sw.DEV_TURN_URL = "turn:127.0.0.1:3478"; // สายผู้เยาว์ต้องมี TURN
  const a = await mkUser(oa);
  const b = await mkUser(ob);
  const server = await S.createServer(ctxOf(a), { name: "Rec srv", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(b), server);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(lo, hi).run();
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  const [A, B] = [await connect(a, room), await connect(b, room)];
  A.send({ t: "call", action: "invite", callId: "c1", video: false });
  await B.call("invite");
  B.send({ t: "call", action: "accept", callId: "c1" });
  await A.call("accept");
  return { a, b, room, A, B };
}
const callOf = (room: string) =>
  runInDurableObject(env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)), (o) => (o as unknown as { getCall(): { rec?: { on: boolean; at: number } | null } | null }).getCall());
const setAt = (room: string, at: number) =>
  runInDurableObject(env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)), (o) => {
    const x = o as unknown as { getCall(): { rec: { at: number } }; setCall(c: unknown): void };
    const c = x.getCall();
    x.setCall({ ...c, rec: { ...c.rec, at } });
  });

describe("#call-record", () => {
  it("ขอ → เห็นแผ่น → อนุญาต = on ทั้งสองฝั่ง · อีกฝั่งหยุด = off ทั้งสองฝั่ง · ครั้งต่อไปต้องขอใหม่", async () => {
    const { A, B, room } = await talk();
    A.rec("ask");
    await B.got("ask");
    B.rec("seen");
    await A.got("seen");
    expect((await callOf(room))?.rec?.on).toBe(false);
    B.rec("allow");
    await Promise.all([A.got("on"), B.got("on")]);
    B.rec("stop");
    await Promise.all([A.got("off"), B.got("off")]);
    expect((await callOf(room))?.rec).toBeNull();
    A.rec("ask");
    await B.got("ask", 2);
    expect(A.ops().filter((x) => x === "on")).toHaveLength(1);
  });

  it("ไม่อนุญาต · คนขออนุญาตให้ตัวเอง · ตอบช้าเกินเวลา = ไม่เริ่ม", async () => {
    const { A, B, room } = await talk();
    A.rec("ask");
    await B.got("ask");
    A.rec("allow");
    B.rec("deny");
    await A.got("deny");
    A.rec("ask");
    await B.got("ask", 2);
    await setAt(room, Date.now() - 30_000);
    B.rec("allow");
    await A.got("deny", 2);
    expect([...A.ops(), ...B.ops()]).not.toContain("on");
    expect((await callOf(room))?.rec).toBeNull();
  });

  it("ขอเกิน 3 ครั้งต่อสาย = no · อีกฝั่งไม่เห็นแผ่นเพิ่ม", async () => {
    const { A, B } = await talk();
    for (const n of [1, 2, 3]) {
      A.rec("ask");
      await B.got("ask", n);
      B.rec("deny");
      await A.got("deny", n);
    }
    A.rec("ask");
    await A.got("no");
    expect(B.ops().filter((x) => x === "ask")).toHaveLength(3);
  });

  for (const [what, oa, ob] of [
    ["คนขอเป็นผู้เยาว์ (ไทย 19)", { birth: birthForAge(19) }, {}],
    ["อีกฝั่งเป็นผู้เยาว์ (ไทย 19)", {}, { birth: birthForAge(19) }],
  ] as const)
    it(`${what}: no · อีกฝั่งไม่ได้รับคำขอ`, async () => {
      const a = await talk();
      const who = oa === undefined || "birth" in oa ? a.a : a.b;
      await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(("birth" in oa ? oa.birth : (ob as { birth: string }).birth), who).run();
      a.A.rec("ask");
      await a.A.got("no");
      expect(a.B.ops()).toEqual([]);
    });

  it("ไม่รู้วันเกิด (ฝั่งใดก็ได้) · เปลี่ยนเป็นไม่ใช่ผู้ใหญ่ระหว่างรอคำตอบ = ไม่เริ่ม", async () => {
    const { A, B, b } = await talk();
    A.rec("ask");
    await B.got("ask");
    await env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(b).run();
    B.rec("allow");
    await A.got("deny");
    A.rec("ask");
    await A.got("no");
    B.rec("ask");
    await B.got("no");
    expect([...A.ops(), ...B.ops()]).not.toContain("on");
  });

  it("สวิตช์ปิด = no เหมือนกัน", async () => {
    const { A, B } = await talk();
    sw.CALL_RECORD_ENABLED = "0";
    A.rec("ask");
    await A.got("no");
    expect(B.ops()).toEqual([]);
  });

  it("หลุดแล้วต่อกลับ = ได้สถานะจริง (on ต่อ · อีกฝั่งหยุดไประหว่างหลุด = off)", async () => {
    const { A, B, a, room } = await talk();
    A.rec("ask");
    await B.got("ask");
    B.rec("allow");
    await A.got("on");
    A.ws.close(1000);
    await B.call("away");
    const A2 = await connect(a, room, "?hold=c1&v=0");
    await A2.got("on");
    A2.ws.close(1000);
    await sleep(50);
    B.rec("stop");
    await B.got("off");
    const A3 = await connect(a, room, "?hold=c1&v=0");
    await A3.got("off");
    expect(A3.ops()).not.toContain("on");
  });

  it("วางสาย = ไม่มีสถานะค้างไปสายถัดไป", async () => {
    const { A, B, room } = await talk();
    A.rec("ask");
    await B.got("ask");
    B.rec("allow");
    await A.got("on");
    A.send({ t: "call", action: "hangup", callId: "c1" });
    await B.call("hangup");
    expect(await callOf(room)).toBeNull();
  });
});
