/** #photo-multi (issue #207 PR 3): ตัด EXIF/พิกัดทุกชนิดรูป + ที่ server ทุกการอัปโหลด · รูปที่ไม่ได้ส่งไม่ค้าง · ส่งหลายรูปข้อความเดียว · กติกาหน้าดูก่อนส่ง */
import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { stripImage } from "../src/lib/strip-image";
import { gridOf, movePhoto, takePhotos, toUpload, type Photo } from "../src/lib/photo-send";
import { UPLOAD_TTL_MS, type ChatRoom } from "../src/realtime/chat-room";
import { createSession } from "../src/server/auth/session";
import type { Env } from "../src/server/env";
import { handleApi } from "../src/server/router";
import { startDm } from "../src/server/services/dm";
import { ctxOf, mkUser, PNG_1PX } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const has = (b: Uint8Array, s: string) => new TextDecoder("latin1").decode(b).includes(s);
const be = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const le = (n: number) => be(n).reverse();
const seg = (m: number, d: Uint8Array) => cat([0xff, m, ((d.length + 2) >> 8) & 255, (d.length + 2) & 255], d);
const GPS = enc("Exif\0\0GPSLatitude=17.9757");
const ICC = seg(0xe2, cat(enc("ICC_PROFILE\0"), [1, 1, 9]));
const JFIF = seg(0xe0, enc("JFIF\0"));
const SCAN = cat(seg(0xda, new Uint8Array([1, 2, 3])), [7, 0xff, 0, 8, 0xff, 0xd0, 9]);
const JPEG = cat([0xff, 0xd8], JFIF, seg(0xe1, GPS), ICC, seg(0xed, enc("PhotoshopCity")), seg(0xfe, enc("comment-secret")), seg(0xdb, new Uint8Array(4)), SCAN, [0xff, 0xd9], enc("HIDDEN-GPS-TAIL"));
const chunk = (t: string, d: Uint8Array) => cat(be(d.length), enc(t), d, [0, 0, 0, 0]);
const PNG = cat(PNG_1PX.subarray(0, 33), chunk("eXIf", GPS), chunk("tEXt", enc("Comment\0home")), chunk("iTXt", enc("XML:com.adobe.xmp")), PNG_1PX.subarray(33), enc("TAIL"));
const riff = (t: string, d: Uint8Array) => cat(enc(t), le(d.length), d, d.length & 1 ? [0] : []);
const webpOf = (...c: Uint8Array[]) => cat(enc("RIFF"), le(4 + c.reduce((n, x) => n + x.length, 0)), enc("WEBP"), ...c);
const vp8x = (f: number) => riff("VP8X", new Uint8Array([f, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
const WEBP = webpOf(vp8x(0x2c), riff("ICCP", enc("icc")), riff("VP8 ", new Uint8Array([1, 2, 3])), riff("EXIF", GPS), riff("XMP ", enc("<xmp/>")));
const GIF_HEAD = cat(enc("GIF89a"), [1, 0, 1, 0, 0x80, 0, 0], new Uint8Array(6));
const NETSCAPE = cat([0x21, 0xff, 11], enc("NETSCAPE2.0"), [3, 1, 0, 0, 0]);
const FRAME = cat([0x21, 0xf9, 4, 0, 0, 0, 0, 0], [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0]);
const GIF = cat(GIF_HEAD, NETSCAPE, [0x21, 0xfe, 6], enc("secret"), [0], [0x21, 0xff, 11], enc("XMP DataXMP"), [3], enc("GPS"), [0], FRAME, FRAME, [0x3b], enc("TAIL"));

describe("ตัดข้อมูลแฝงในรูป", () => {
  it("JPEG: ทิ้ง EXIF/IPTC/คอมเมนต์/รูปซ่อนต่อท้าย · เก็บสี + ภาพ", () => {
    expect(stripImage(JPEG)).toEqual({ type: "image/jpeg", data: cat([0xff, 0xd8], JFIF, ICC, seg(0xdb, new Uint8Array(4)), SCAN, [0xff, 0xd9]) });
    // หลายรอบสแกน (progressive) + ไฟล์ขาดท้าย
    const p = cat([0xff, 0xd8], SCAN, seg(0xe1, GPS), SCAN);
    expect(stripImage(p)!.data).toEqual(cat([0xff, 0xd8], SCAN, SCAN));
  });
  it("PNG · WebP (ปิดธง EXIF/XMP + แก้ความยาว) · GIF (ยังเคลื่อนไหว)", () => {
    expect(stripImage(PNG)).toEqual({ type: "image/png", data: PNG_1PX });
    expect(stripImage(WEBP)).toEqual({ type: "image/webp", data: webpOf(vp8x(0x20), riff("ICCP", enc("icc")), riff("VP8 ", new Uint8Array([1, 2, 3]))) });
    expect(stripImage(GIF)).toEqual({ type: "image/gif", data: cat(GIF_HEAD, NETSCAPE, FRAME, FRAME, [0x3b]) });
  });
  it("ทำซ้ำได้ผลเดิม · อ่านไม่ได้/ไม่ใช่รูป/HEIC/ตัดกลางทุกตำแหน่ง = ไม่หลุดพิกัด ไม่ล้ม", () => {
    for (const b of [JPEG, PNG, WEBP, GIF]) {
      const once = stripImage(b)!;
      expect(stripImage(once.data)).toEqual(once);
      for (let n = 0; n < b.length; n++) {
        const r = stripImage(b.subarray(0, n));
        if (r) for (const s of ["GPS", "secret", "home", "xmp"]) expect(has(r.data, s)).toBe(false);
      }
    }
    for (const b of [new Uint8Array(), enc("hello"), cat([0, 0, 0, 24], enc("ftypheic"), GPS), PNG_1PX.subarray(0, 8)]) expect(stripImage(b)).toBeNull();
  });
});

describe("หน้าดูก่อนส่ง (กติกา)", () => {
  const ph = (id: string, state: Photo["state"] = "ready") => ({ id, state }) as Photo;
  it("สูงสุด 10 · เรียงลำดับ · ลองใหม่เฉพาะที่ยังไม่สำเร็จ · ตาราง +N", () => {
    expect(takePhotos(8, [1, 2, 3])).toEqual({ take: [1, 2], over: true });
    expect(takePhotos(0, [1])).toEqual({ take: [1], over: false });
    expect(takePhotos(10, [1])).toEqual({ take: [], over: true });
    const l = [ph("a"), ph("b"), ph("c")];
    expect(movePhoto(l, "a", 1).map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(movePhoto(l, "a", -1)).toBe(l);
    expect(movePhoto(l, "c", 1)).toBe(l);
    expect(toUpload([ph("a", "done"), ph("b", "failed"), ph("c")]).map((x) => x.id)).toEqual(["b", "c"]);
    expect([gridOf(1, false), gridOf(4, false), gridOf(10, false), gridOf(10, true)]).toEqual([{ show: 1, more: 0 }, { show: 4, more: 0 }, { show: 4, more: 6 }, { show: 10, more: 0 }]);
  });
});

for (const r2 of [false, true])
  describe(r2 ? "server (R2)" : "server (เก็บใน DO)", () => {
    const e = (r2 ? env : { ...env, MEDIA: undefined }) as unknown as Env;
    const stubOf = (room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    async function call(uid: string, path: string, body: BodyInit, type = "application/json") {
      const s = await createSession(ctxOf(uid), uid);
      return (await handleApi(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": type }, body }), e))!;
    }
    const upload = async (uid: string, room: string, b: Uint8Array = PNG_1PX, type = "image/png") => {
      const r = await call(uid, `/api/upload?room=${encodeURIComponent(room)}`, b, type);
      return { status: r.status, key: ((await r.json()) as { key: string }).key };
    };
    const discard = async (uid: string, room: string, keys: unknown) => ((await (await call(uid, "/api/upload/discard", JSON.stringify({ room, keys }))).json()) as { dropped: number }).dropped;
    const stored = async (room: string, key: string) =>
      r2 ? env.MEDIA!.get(key).then(async (o) => (o ? new Uint8Array(await o.arrayBuffer()) : null)) : stubOf(room).getBlob(key).then((b) => (b ? new Uint8Array(b.data) : null));
    const used = async () => (await env.DB.prepare("SELECT bytes FROM file_storage WHERE id = 1").first<{ bytes: number }>())!.bytes;
    const tokens = async (key: string) => (await env.DB.prepare("SELECT count(*) AS n FROM media_tokens WHERE r2_key = ?").bind(key).first<{ n: number }>())!.n;
    async function pair() {
      const [a, b] = [await mkUser(), await mkUser()].sort();
      await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(a, b).run();
      return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
    }

    it("ทุกชนิดที่อัปโหลดถูกตัดพิกัดก่อนเก็บ · ชนิดตามเนื้อไฟล์จริง · ไม่ใช่รูป = 415", async () => {
      const { a, room } = await pair();
      for (const [b, type, ext] of [[JPEG, "image/jpeg", "jpg"], [PNG, "image/png", "png"], [WEBP, "image/webp", "webp"], [GIF, "image/gif", "gif"], [JPEG, "image/png", "jpg"]] as const) {
        const { status, key } = await upload(a, room, b, type);
        expect(status).toBe(201);
        expect(key.endsWith(`.${ext}`)).toBe(true);
        expect(await stored(room, key)).toEqual(stripImage(b)!.data);
      }
      expect((await upload(a, room, enc("<svg onload=x>"), "image/png")).status).toBe(415);
    });

    it("10 รูป + คำบรรยาย = ข้อความเดียว · 11 = ปฏิเสธ · คำหยาบในคำบรรยายถูกปิด · รายการแชทไม่ว่าง", async () => {
      const { a, b, room } = await pair();
      const keys: string[] = [];
      for (let i = 0; i < 10; i++) keys.push((await upload(a, room)).key);
      const send = (attachments: string[], content?: string) => call(a, `/api/rooms/${encodeURIComponent(room)}/messages`, JSON.stringify({ attachments, content, nonce: "n1" }));
      expect((await send([...keys, keys[0]])).status).toBe(422);
      expect((await send(keys, "ทริปวังเวียง fuck")).status).toBe(201);
      expect((await send(keys, "ทริปวังเวียง")).status).toBe(201); // ส่งซ้ำ nonce เดิม
      const list = await stubOf(room).historyFor(room, b, null);
      expect(list).toHaveLength(1);
      expect(list[0].attachments).toEqual(keys);
      expect(list[0].content).toMatch(/^ทริปวังเวียง \*+$/);
    });

    it("ยกเลิก = ลบรูปที่ยังไม่ส่ง + คืนพื้นที่ · ลบรูปที่ส่งแล้ว/ของคนอื่นไม่ได้ · ส่งรูปที่ลบไปแล้วไม่ได้", async () => {
      const { a, b, room } = await pair();
      const base = await used();
      const [k1, k2, k3] = [(await upload(a, room)).key, (await upload(a, room)).key, (await upload(b, room)).key];
      if (!r2) expect(await used()).toBe(base + 3 * PNG_1PX.length);
      await stubOf(room).sendMessage(room, a, { attachments: [k1] });
      expect(await discard(a, room, [k1, k2, k3, "x", 5, null])).toBe(1);
      expect(await discard(a, room, "nope")).toBe(0);
      expect([!!(await stored(room, k1)), !!(await stored(room, k2)), !!(await stored(room, k3))]).toEqual([true, false, true]);
      expect([await tokens(k1), await tokens(k2)]).toEqual([1, 0]);
      if (!r2) expect(await used()).toBe(base + 2 * PNG_1PX.length);
      const again = await call(a, `/api/rooms/${encodeURIComponent(room)}/messages`, JSON.stringify({ attachments: [k2] }));
      expect(((await again.json()) as { error: string }).error).toBe("photo_expired");
      const out = await mkUser();
      expect((await call(out, "/api/upload/discard", JSON.stringify({ room, keys: [k3] }))).status).toBeGreaterThanOrEqual(403);
      expect(await stored(room, k3)).not.toBeNull();
    });

    it("ปิดหน้ากลางทาง: ค้างเกิน 24 ชม. alarm ลบเอง · รูปที่ส่งแล้วไม่ถูกแตะ", async () => {
      const { a, room } = await pair();
      const [sent, left, fresh] = [(await upload(a, room)).key, (await upload(a, room)).key, (await upload(a, room)).key];
      await stubOf(room).sendMessage(room, a, { attachments: [sent] });
      await runInDurableObject(stubOf(room), async (_i, st) => {
        st.storage.sql.exec("UPDATE uploads SET created_at = ? WHERE key = ?", Date.now() - UPLOAD_TTL_MS - 1, left);
        await st.storage.setAlarm(Date.now() + 60_000);
      });
      expect(await runDurableObjectAlarm(stubOf(room))).toBe(true);
      expect([!!(await stored(room, sent)), !!(await stored(room, left)), !!(await stored(room, fresh))]).toEqual([true, false, true]);
      expect(await runInDurableObject(stubOf(room), (_i, st) => st.storage.getAlarm())).toBeGreaterThan(0); // ยังมีรูปค้าง = ตั้งปลุกต่อ
    });

    it("ลบบัญชี = ลบรูปในห้อง + คืนพื้นที่ที่นับไว้", async () => {
      const { a, room } = await pair();
      const base = await used();
      const { key } = await upload(a, room);
      await runInDurableObject(stubOf(room), (i) => (i as unknown as ChatRoom).purgeAuthor(a));
      expect(await used()).toBe(base);
      if (!r2) expect(await stored(room, key)).toBeNull();
    });
  });
