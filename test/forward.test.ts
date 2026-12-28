/** #msg-forward (issue #206 PR A): ส่งต่อข้อความ/รูป/เสียง/ไฟล์ — อ่านต้นทางจาก DO · คัดลอกไฟล์ฝั่ง server · สิทธิ์ต้นทาง/ปลายทาง · nonce · ล้มกลางทาง · 18+ · ไม่มีคนส่งเดิม */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { blockUser } from "../src/server/services/blocks";
import { startDm } from "../src/server/services/dm";
import { storageCapBytes } from "../src/server/services/files";
import { exportMyData } from "../src/server/services/privacy";
import * as S from "../src/server/services/servers";
import type { Message } from "../src/realtime/protocol";
import { ChatRoom } from "../src/realtime/chat-room";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const OGG = cat(enc("OggS"), new Uint8Array(24), enc("OpusHead"), new Uint8Array(64));
const PDF = enc("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
async function dm(a: string, b: string) {
  await befriend(a, b);
  return `dm:${await startDm(ctxOf(a), b)}`;
}
async function putImage(uid: string, room: string): Promise<string> {
  const r = await SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "image/png" }, body: PNG });
  expect(r.status).toBe(201);
  return ((await r.json()) as { key: string }).key;
}
async function putFile(uid: string, room: string, q: string, body: Uint8Array): Promise<string> {
  const r = await SELF.fetch(`${ORIGIN}/api/files?room=${encodeURIComponent(room)}&${q}`, {
    method: "POST",
    headers: { ...(await headers(uid)), "Content-Type": "application/octet-stream" },
    body,
  });
  expect(r.status).toBe(201);
  return ((await r.json()) as { key: string }).key;
}
const putVoice = (uid: string, room: string) => putFile(uid, room, "voice=1&dur=4200&wave=AQID", OGG);
const putPdf = (uid: string, room: string) => putFile(uid, room, "name=plan.pdf", PDF);

type Res = { results: ({ room: string; ok: true; id: string } | { room: string; ok: false; error: string })[] };
async function forward(uid: string, from: string, id: string, rooms: string[], nonces?: string[]) {
  const r = await SELF.fetch(`${ORIGIN}/api/forward`, {
    method: "POST",
    headers: { ...(await headers(uid)), "Content-Type": "application/json" },
    body: JSON.stringify({ from, id, to: rooms.map((room, i) => ({ room, nonce: nonces?.[i] ?? crypto.randomUUID() })) }),
  });
  return { status: r.status, body: (await r.json()) as Res & { error?: string } };
}
async function history(uid: string, room: string): Promise<Message[]> {
  return stubOf(room).historyFor(room, uid, null, true);
}
const used = async () => (await env.DB.prepare("SELECT bytes, files FROM file_storage WHERE id = 1").first<{ bytes: number; files: number }>())!;

describe("#msg-forward: ส่งต่อได้", () => {
  it("ตัวหนังสือ + รูป + เสียง → 2 ห้อง · ป้าย forwarded · key ใหม่ของผู้ส่งต่อในห้องปลายทาง · เสียงเก็บ dur/wave · ไม่มีคนส่งเดิม/ห้องเดิม", async () => {
    const a = await mkUser({ name: "fwd_src_author" });
    const me = await mkUser();
    const c1 = await mkUser();
    const c2 = await mkUser();
    const src = await dm(a, me);
    const d1 = await dm(me, c1);
    const d2 = await dm(me, c2);
    const img = await putImage(a, src);
    const voice = await putVoice(a, src);
    await runInDurableObject(stubOf(src), (_i, st) => st.storage.sql.exec("INSERT INTO transcripts (key, text, created_at) VALUES (?, 'ความลับในคำถอด', 0)", voice));
    const m = await stubOf(src).sendMessage(src, a, { content: "ดูนี่", attachments: [img, voice] });

    const r = await forward(me, src, m.id, [d1, d2]);
    expect(r.status).toBe(200);
    expect(r.body.results.map((x) => x.ok)).toEqual([true, true]);
    for (const [room, viewer] of [[d1, c1], [d2, c2]] as const) {
      const got = (await history(viewer, room)).find((x) => x.forwarded)!;
      expect(got.author_id).toBe(me);
      expect(got.content).toBe("ดูนี่");
      expect(got.attachments).toHaveLength(2);
      const [kind, id] = room.split(":");
      for (const k of got.attachments) expect(k).toMatch(new RegExp(`^(att|file)/${kind}/${id}/${me}/`));
      expect(got.attachments).not.toContain(img);
      expect(got.files![0].voice).toEqual({ dur: 4200, wave: "AQID" });
      const raw = JSON.stringify(got);
      expect(raw).not.toContain(a);
      expect(raw).not.toContain(src.split(":")[1]);
      // คำถอดของต้นฉบับไม่ตามมา
      const tr = await runInDurableObject(stubOf(room), (_i, st) => st.storage.sql.exec("SELECT count(*) AS n FROM transcripts").one().n);
      expect(tr).toBe(0);
      // ปลายทางเปิดรูป/เสียงได้ · key เดิมของห้องต้นทางเปิดไม่ได้
      const h = await headers(viewer);
      expect((await SELF.fetch(`${ORIGIN}/api/media/${got.attachments.find((k) => k.startsWith("att/"))}`, { headers: h })).status).toBe(200);
      expect((await SELF.fetch(`${ORIGIN}/api/files/${got.files![0].key}`, { headers: h })).status).toBe(200);
      expect((await SELF.fetch(`${ORIGIN}/api/media/${img}`, { headers: h })).status).toBe(404);
      expect((await SELF.fetch(`${ORIGIN}/api/files/${voice}`, { headers: h })).status).toBe(403);
    }
    // ไฟล์ดาวน์โหลดข้อมูลของผู้ส่งต่อ: มีป้าย forwarded ไม่มีชื่อคนเดิม
    const ex = JSON.stringify((await exportMyData(ctxOf(me))).messages);
    expect(ex).toContain('"forwarded":true');
    expect(ex).not.toContain(a);
  });

  it("ต้นฉบับถูกลบ/ไฟล์ต้นทางหมดอายุหลังส่งต่อ → สำเนายังเปิดได้", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const pdf = await putPdf(a, src);
    const m = await stubOf(src).sendMessage(src, a, { attachments: [pdf] });
    const r = await forward(me, src, m.id, [dst]);
    expect(r.body.results[0].ok).toBe(true);
    await stubOf(src).hideMessage(m.id, a, false);
    const copy = (await history(c, dst)).find((x) => x.forwarded)!;
    const res = await SELF.fetch(`${ORIGIN}/api/files/${copy.files![0].key}`, { headers: await headers(c) });
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
  });

  it("nonce เดิม = ไม่ส่งซ้ำ ไม่คัดลอกไฟล์ซ้ำ ไม่นับพื้นที่ซ้ำ", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const m = await stubOf(src).sendMessage(src, a, { attachments: [await putPdf(a, src)] });
    const n = crypto.randomUUID();
    const first = await forward(me, src, m.id, [dst], [n]);
    const after1 = await used();
    const again = await forward(me, src, m.id, [dst], [n]);
    expect(again.body.results[0]).toEqual(first.body.results[0]);
    expect(await used()).toEqual(after1);
    expect((await history(c, dst)).filter((x) => x.forwarded)).toHaveLength(1);
  });

  it("ส่งต่อตำแหน่งของตัวเองได้ · ของคนอื่นไม่ได้", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const loc = { lat: 13.75, lng: 100.5, acc: 20 };
    const mine = await stubOf(src).sendMessage(src, me, { location: loc });
    expect((await forward(me, src, mine.id, [dst])).body.results[0].ok).toBe(true);
    const theirs = await stubOf(src).sendMessage(src, a, { location: loc });
    const r = await forward(me, src, theirs.id, [dst]);
    expect(r.status).toBe(403);
    expect(r.body.error).toBe("location_not_yours");
  });
});

describe("#msg-forward: ส่งต่อไม่ได้", () => {
  it("อ่านห้องต้นทางไม่ได้ · id ปลอม · ข้อความที่ลบแล้ว · การ์ดสาย · เกิน 5 ห้อง", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const out = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(out, a);
    const m = await stubOf(src).sendMessage(src, a, { content: "ส่วนตัว" });
    const notMember = await forward(out, src, m.id, [dst]);
    expect(notMember.status).toBe(403);
    expect(notMember.body.error).toBe("room_forbidden");
    const mine = await dm(me, out);
    expect((await forward(me, src, "nope", [mine])).body.error).toBe("message_deleted");
    await stubOf(src).hideMessage(m.id, a, false);
    expect((await forward(me, src, m.id, [mine])).body.error).toBe("message_deleted");
    const callId = await runInDurableObject(stubOf(src), (_i, st) => {
      st.storage.sql.exec("INSERT INTO messages (id, author_id, content, attachments, call, created_at) VALUES ('call1', ?, NULL, '[]', ?, 0)", a, JSON.stringify({ status: "no_answer", video: false }));
      return "call1";
    });
    expect((await forward(me, src, callId, [mine])).body.error).toBe("not_forwardable");
    const ok = await stubOf(src).sendMessage(src, a, { content: "ok" });
    const six = await Promise.all(Array.from({ length: 6 }, async () => dm(me, await mkUser())));
    const r = await forward(me, src, ok.id, six);
    expect(r.status).toBe(422);
    expect(r.body.error).toBe("forward_rooms");
  });

  it("ปลายทางโพสต์ไม่ได้ (บล็อกกัน) = ห้องนั้นไม่สำเร็จ บอกเหตุ · ห้องอื่นสำเร็จ · ไม่เป็นสมาชิกปลายทาง = room_forbidden", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const blocked = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const bad = await dm(me, blocked);
    const good = await dm(me, c);
    await blockUser(ctxOf(blocked), me);
    const strangers = await dm(a, c);
    const m = await stubOf(src).sendMessage(src, a, { content: "hi" });
    const r = await forward(me, src, m.id, [bad, good, strangers]);
    expect(r.body.results).toEqual([
      { room: bad, ok: false, error: "blocked" },
      expect.objectContaining({ room: good, ok: true }),
      { room: strangers, ok: false, error: "room_forbidden" },
    ]);
  });

  it("key ปลอมจาก client ใช้ไม่ได้: body ที่ใส่ content/attachments เองถูกเมิน (อ่านจาก DO เท่านั้น)", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const secret = await putPdf(a, src);
    const m = await stubOf(src).sendMessage(src, a, { content: "แค่ข้อความ" });
    const res = await SELF.fetch(`${ORIGIN}/api/forward`, {
      method: "POST",
      headers: { ...(await headers(me)), "Content-Type": "application/json" },
      body: JSON.stringify({ from: src, id: m.id, content: "ปลอม", attachments: [secret], to: [{ room: dst, nonce: crypto.randomUUID() }] }),
    });
    expect(res.status).toBe(200);
    const got = (await history(c, dst)).find((x) => x.forwarded)!;
    expect(got.content).toBe("แค่ข้อความ");
    expect(got.attachments).toEqual([]);
    // ส่งข้อความปกติพร้อม key ห้องอื่น = ถูกปฏิเสธเหมือนเดิม
    let err = "";
    try {
      await stubOf(dst).sendMessage(dst, me, { attachments: [secret] });
    } catch (e) {
      err = (e as Error).message;
    }
    expect(err).toBe("invalid_attachment");
  });

  it("#msg-forward-fix1: DO บันทึกแล้วแต่คำตอบ RPC หาย → นับว่าสำเร็จ ไม่ undo (รูปยังเปิดได้ · ตัวนับไม่คืน)", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const m = await stubOf(src).sendMessage(src, a, { content: "รูป", attachments: [await putImage(a, src), await putPdf(a, src)] });
    const before = await used();
    // ห้องปลายทาง: บันทึกจริงแล้วโยน error แทนคำตอบ (เหมือน RPC หลุดหลังเขียน)
    // (RPC หาเมธอดจาก prototype → ห่อที่ prototype เฉพาะห้องนี้ แล้วคืนของเดิม)
    const proto = ChatRoom.prototype as unknown as { sendMessage: (this: unknown, room: string, ...x: unknown[]) => Promise<unknown> };
    const orig = proto.sendMessage;
    proto.sendMessage = async function (this: unknown, room: string, ...x: unknown[]) {
      const out = await orig.call(this, room, ...x);
      if (room === dst) throw new Error("rpc_lost");
      return out;
    };
    let r: Awaited<ReturnType<typeof forward>>;
    try {
      r = await forward(me, src, m.id, [dst]);
    } finally {
      proto.sendMessage = orig;
    }
    expect(r.status).toBe(200);
    const res = r.body.results[0];
    expect(res.ok).toBe(true);
    const got = (await history(c, dst)).filter((x) => x.forwarded);
    expect(got).toHaveLength(1);
    expect(res.ok && res.id).toBe(got[0].id);
    // ไฟล์ยังอยู่ + ผู้รับเปิดได้ + ตัวนับพื้นที่ไม่ถูกคืน
    expect((await used()).files).toBe(before.files + 1);
    for (const k of got[0].attachments ?? []) {
      const path = k.startsWith("file/") ? "files" : "media";
      const o = await SELF.fetch(`${ORIGIN}/api/${path}/${k}`, { headers: await headers(c) });
      expect(o.status, k).toBe(200);
    }
  });

  it("พื้นที่เต็มกลางทาง = ห้องนั้น storage_full · ไม่มีไฟล์กำพร้า · ตัวนับพื้นที่/ต่อวันกลับเท่าเดิม", async () => {
    const a = await mkUser();
    const me = await mkUser();
    const c = await mkUser();
    const src = await dm(a, me);
    const dst = await dm(me, c);
    const m = await stubOf(src).sendMessage(src, a, { attachments: [await putPdf(a, src), await putPdf(a, src)] });
    const before = await used();
    await env.DB.prepare("UPDATE file_storage SET bytes = ? WHERE id = 1").bind(storageCapBytes(env) - Math.floor(PDF.length * 1.5)).run();
    const set = await used();
    const r = await forward(me, src, m.id, [dst]);
    expect(r.body.results[0]).toEqual({ room: dst, ok: false, error: "storage_full" });
    expect(await used()).toEqual(set);
    const day = await env.DB.prepare("SELECT coalesce(sum(bytes), 0) AS b FROM file_usage_daily WHERE user_id = ?").bind(me).first<{ b: number }>();
    expect(day!.b).toBe(0);
    const left = await runInDurableObject(stubOf(dst), (_i, st) => st.storage.sql.exec("SELECT count(*) AS n FROM files").one().n);
    expect(left).toBe(0);
    expect((await history(c, dst)).length).toBe(0);
    await env.DB.prepare("UPDATE file_storage SET bytes = ?, files = ? WHERE id = 1").bind(before.bytes, before.files).run();
  });

  it("ห้อง 18+: รูป/ไฟล์ส่งต่อออกไปห้องที่ไม่ใช่ 18+ ไม่ได้ · ตัวหนังสือได้ · ระหว่างห้อง 18+ ได้", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "Adult srv", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(me), server);
    const adultCh = await S.createChannel(ctxOf(owner), server, { name: "18plus" });
    await S.updateChannel(ctxOf(owner), adultCh, { nsfw: true });
    const adult2 = await S.createChannel(ctxOf(owner), server, { name: "18plus2" });
    await S.updateChannel(ctxOf(owner), adult2, { nsfw: true });
    const src = `channel:${adultCh}`;
    const dst = await dm(me, owner);
    const img = await stubOf(src).sendMessage(src, owner, { attachments: [await putImage(owner, src)] });
    const txt = await stubOf(src).sendMessage(src, owner, { content: "แค่คำ" });
    const r = await forward(me, src, img.id, [dst, `channel:${adult2}`]);
    expect(r.body.results[0]).toEqual({ room: dst, ok: false, error: "nsfw_media" });
    expect(r.body.results[1].ok).toBe(true);
    expect((await forward(me, src, txt.id, [dst])).body.results[0].ok).toBe(true);
  });

  it("ห้องที่ปิดแนบไฟล์: ไฟล์ส่งต่อเข้าไม่ได้ · เสียงได้ (เหมือนอัปโหลดเอง)", async () => {
    const owner = await mkUser();
    const me = await mkUser();
    const server = await S.createServer(ctxOf(owner), { name: "No files", country_zone: "th", is_discoverable: true });
    await S.joinDiscoverableServer(ctxOf(me), server);
    const ch = await S.createChannel(ctxOf(owner), server, { name: "nofiles" });
    await S.updateChannel(ctxOf(owner), ch, { allow_files: false });
    const src = await dm(owner, me);
    const pdf = await stubOf(src).sendMessage(src, owner, { attachments: [await putPdf(owner, src)] });
    const voice = await stubOf(src).sendMessage(src, owner, { attachments: [await putVoice(owner, src)] });
    expect((await forward(me, src, pdf.id, [`channel:${ch}`])).body.results[0]).toEqual({ room: `channel:${ch}`, ok: false, error: "files_disabled" });
    expect((await forward(me, src, voice.id, [`channel:${ch}`])).body.results[0].ok).toBe(true);
  });
});
