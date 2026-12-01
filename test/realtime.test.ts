/** Durable Object ChatRoom: WebSocket, presence, typing, ยังไม่อ่าน, ตัดการเชื่อมต่อ, รูปแนบ (R2), สติกเกอร์ */
import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { unreadRooms } from "../src/server/services/rooms";
import * as S from "../src/server/services/servers";
import type { ServerMsg } from "../src/realtime/protocol";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";

async function auth(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}

class Client {
  msgs: ServerMsg[] = [];
  closed: number | null = null;
  constructor(public ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => this.msgs.push(JSON.parse(e.data as string)));
    ws.addEventListener("close", (e) => (this.closed = e.code));
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async waitFor<T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 5000) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const hit = this.msgs.find((m) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>));
      if (hit) return hit as Extract<ServerMsg, { t: T }>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timeout waiting for ${t}`);
  }
  async waitClosed(ms = 2000) {
    const start = Date.now();
    while (this.closed === null && Date.now() - start < ms) await new Promise((r) => setTimeout(r, 10));
    return this.closed;
  }
}

async function connect(uid: string | null, room: string, origin: string | null = ORIGIN) {
  const headers: Record<string, string> = { Upgrade: "websocket" };
  if (uid) Object.assign(headers, await auth(uid));
  if (origin) headers.Origin = origin;
  else delete headers.Origin;
  const res = await SELF.fetch(`${ORIGIN}/api/rt/${encodeURIComponent(room)}`, { headers });
  return { res, client: res.webSocket ? new Client(res.webSocket) : null };
}

let owner: string, member: string, outsider: string, server: string, room: string, channelId: string;

beforeAll(async () => {
  owner = await mkUser();
  member = await mkUser();
  outsider = await mkUser();
  server = await S.createServer(ctxOf(owner), { name: "RT Test", country_zone: "th", is_discoverable: true });
  await S.joinDiscoverableServer(ctxOf(member), server);
  channelId = (await S.listChannels(ctxOf(owner), server))[0].id;
  room = `channel:${channelId}`;
});

describe("เชื่อมต่อ WebSocket", () => {
  it("ไม่มี Origin / Origin อื่น → 403 (กัน Cross-Site WebSocket Hijacking)", async () => {
    expect((await connect(owner, room, null)).res.status).toBe(403);
    expect((await connect(owner, room, "https://evil.test")).res.status).toBe(403);
  });
  it("ไม่ล็อกอิน → 401 · คนนอก → 403 · room ปลอม → 403", async () => {
    expect((await connect(null, room)).res.status).toBe(401);
    expect((await connect(outsider, room)).res.status).toBe(403);
    expect((await connect(owner, "channel:../../x")).res.status).toBe(403);
  });
  it("สมาชิก → 101 + hello (ประวัติ + คนออนไลน์)", async () => {
    const { res, client } = await connect(owner, room);
    expect(res.status).toBe(101);
    const hello = await client!.waitFor("hello");
    expect(hello.room).toBe(room);
    expect(hello.online).toContain(owner);
    client!.ws.close();
  });
});

describe("ข้อความสด / presence / typing / ยังไม่อ่าน", () => {
  it("ส่ง → ทุกคนในห้องได้รับ · ack พร้อม nonce · nonce ซ้ำไม่สร้างซ้ำ", async () => {
    const a = (await connect(owner, room)).client!;
    const b = (await connect(member, room)).client!;
    await b.waitFor("presence", (m) => m.online.includes(owner) && m.online.includes(member));
    a.send({ t: "send", nonce: "n1", content: "GG" });
    const ack = await a.waitFor("ack", (m) => m.nonce === "n1");
    const got = await b.waitFor("message", (m) => m.message.content === "GG");
    expect(got.message.author_id).toBe(owner);
    a.send({ t: "send", nonce: "n1", content: "GG" });
    const ack2 = await a.waitFor("ack", (m) => m.nonce === "n1" && m !== ack);
    expect(ack2.id).toBe(ack.id);
    a.ws.close();
    b.ws.close();
  });

  it("typing ส่งถึงคนอื่น ไม่สะท้อนกลับคนพิมพ์", async () => {
    const a = (await connect(owner, room)).client!;
    const b = (await connect(member, room)).client!;
    await b.waitFor("hello");
    a.send({ t: "typing" });
    expect((await b.waitFor("typing")).user_id).toBe(owner);
    await new Promise((r) => setTimeout(r, 50));
    expect(a.msgs.some((m) => m.t === "typing")).toBe(false);
    a.ws.close();
    b.ws.close();
  });

  it("presence อัปเดตเมื่อมีคนออก", async () => {
    const a = (await connect(owner, room)).client!;
    const b = (await connect(member, room)).client!;
    await a.waitFor("presence", (m) => m.online.includes(member));
    b.ws.close();
    await a.waitFor("presence", (m) => !m.online.includes(member));
    a.ws.close();
  });

  it("แก้/ลบผ่าน WebSocket: แก้ของคนอื่นไม่ได้ · ลบ = ซ่อน (ทุกคนเห็น tombstone)", async () => {
    const a = (await connect(owner, room)).client!;
    const b = (await connect(member, room)).client!;
    b.send({ t: "send", nonce: "e1", content: "ของ member" });
    const { id } = await b.waitFor("ack", (m) => m.nonce === "e1");
    a.send({ t: "edit", id, content: "owner แก้" });
    expect((await a.waitFor("error")).code).toBe("forbidden");
    b.send({ t: "edit", id, content: "แก้แล้ว" });
    expect((await a.waitFor("update", (m) => m.message.id === id)).message.edited_at).not.toBeNull();
    a.send({ t: "delete", id }); // owner ลบได้ (moderate)
    const del = await b.waitFor("update", (m) => m.message.id === id && m.message.deleted_at !== null);
    expect(del.message.content).toBeNull();
    a.ws.close();
    b.ws.close();
  });

  it("ยังไม่อ่าน: last_message_at ถูกเขียนลง D1 ผ่าน alarm · read แล้วหายจากรายการ", async () => {
    const a = (await connect(owner, room)).client!;
    a.send({ t: "send", nonce: "u1", content: "unread test" });
    await a.waitFor("ack", (m) => m.nonce === "u1");
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await unreadRooms(ctxOf(member))).toContain(room);
    expect(await stub.unreadCount(room, member, 0)).toBeGreaterThan(0);
    const b = (await connect(member, room)).client!;
    await b.waitFor("hello");
    b.send({ t: "read" });
    await new Promise((r) => setTimeout(r, 100));
    expect(await unreadRooms(ctxOf(member))).not.toContain(room);
    a.ws.close();
    b.ws.close();
  });

  it("ถูกเตะ → socket ถูกตัด (4003) และส่งต่อไม่ได้", async () => {
    const victim = await mkUser();
    await S.joinDiscoverableServer(ctxOf(victim), server);
    const v = (await connect(victim, room)).client!;
    await v.waitFor("hello");
    await S.kickMember(ctxOf(owner), server, victim);
    expect(await v.waitClosed()).toBe(4003);
    expect((await connect(victim, room)).res.status).toBe(403);
  });

  it("rate limit: ส่งรัวเกิน 15 ข้อความ/10 วินาที → rate_limited", async () => {
    const u = await mkUser();
    await S.joinDiscoverableServer(ctxOf(u), server);
    const c = (await connect(u, room)).client!;
    await c.waitFor("hello");
    for (let i = 0; i < 16; i++) c.send({ t: "send", nonce: `r${i}`, content: `spam ${i}` });
    expect((await c.waitFor("error", (m) => m.code === "rate_limited", 8000)).nonce).toBe("r15");
    c.ws.close();
  });
});

describe("รูปแนบ (R2) / สติกเกอร์", () => {
  it("อัปโหลดรูป → แนบได้เฉพาะไฟล์ของตัวเองในห้องนี้ · คนนอกเปิดรูปไม่ได้", async () => {
    const up = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { ...(await auth(member)), "Content-Type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
    });
    expect(up.status).toBe(201);
    const { key, url } = (await up.json()) as { key: string; url: string };
    expect(key.startsWith(`att/channel/${channelId}/${member}/`)).toBe(true);

    const send = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, {
      method: "POST",
      headers: await auth(member),
      body: JSON.stringify({ attachments: [key] }),
    });
    expect(send.status).toBe(201);
    const stolen = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, {
      method: "POST",
      headers: await auth(owner),
      body: JSON.stringify({ attachments: [key] }),
    });
    expect(stolen.status).toBe(422);
    expect(((await stolen.json()) as { error: string }).error).toBe("invalid_attachment");

    expect((await SELF.fetch(`${ORIGIN}${url}`, { headers: await auth(owner) })).status).toBe(200);
    expect((await SELF.fetch(`${ORIGIN}${url}`, { headers: await auth(outsider) })).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}${url}`)).status).toBe(404);
  });

  it("ไฟล์ไม่ใช่รูป / ใหญ่เกิน 5 MB ถูกปฏิเสธ", async () => {
    const bad = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { ...(await auth(member)), "Content-Type": "text/html" },
      body: "<script>",
    });
    expect(bad.status).toBe(415);
    const big = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { ...(await auth(member)), "Content-Type": "image/png" },
      body: new Uint8Array(5 * 1024 * 1024 + 1),
    });
    expect(big.status).toBe(413);
  });

  it("สติกเกอร์: แพ็กที่ยังไม่เผยแพร่ใช้ไม่ได้ · เผยแพร่แล้วใช้ได้และเปิดไฟล์สาธารณะได้", async () => {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO sticker_packs (id, slug, name, is_published, created_at) VALUES ('p1', 'r2test', 'R2 test', 0, ?)").bind(now),
      env.DB.prepare("INSERT INTO stickers (id, pack_id, name, r2_key, created_at) VALUES ('k1', 'p1', 'gg', 'stk/r2test/gg.webp', ?)").bind(now),
    ]);
    await env.MEDIA!.put("stk/r2test/gg.webp", new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: "image/webp" } });
    const send = (sticker_id: string) =>
      auth(member).then((h) =>
        SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", headers: h, body: JSON.stringify({ sticker_id }) }),
      );
    expect((await send("k1")).status).toBe(422);
    expect((await SELF.fetch(`${ORIGIN}/api/media/stk/r2test/gg.webp`)).status).toBe(404);
    await env.DB.prepare("UPDATE sticker_packs SET is_published = 1 WHERE id = 'p1'").run();
    expect((await send("k1")).status).toBe(201);
    expect((await SELF.fetch(`${ORIGIN}/api/media/stk/r2test/gg.webp`)).status).toBe(200);
    const packs = (await (await SELF.fetch(`${ORIGIN}/api/stickers`)).json()) as { slug: string }[];
    expect(packs.map((p) => p.slug)).toContain("r2test");
  });
});
