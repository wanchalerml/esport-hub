/** #esport-voice-msg: ตรวจชนิดเสียงจากเนื้อไฟล์ · อัปโหลด (ยาว 1 วิ–5 นาที · เพดานต่อวันร่วมกับไฟล์) · ตัวอย่าง "🎤 0:12" · ถอดเสียง (cache · เพดาน 40% · ต่อคน) */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { detectVoice } from "../src/server/files/detect";
import { startDm } from "../src/server/services/dm";
import { fileLimits } from "../src/server/services/files";
import { STT_SHARE, sttTurboNeurons } from "../src/server/translate/stt";
import { utcDay } from "../src/server/usage";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const pad = (b: Uint8Array) => cat(b, new Uint8Array(64));
const WEBM = pad(cat([0x1a, 0x45, 0xdf, 0xa3], enc("..webm..A_OPUS..")));
const WEBM_VIDEO = pad(cat([0x1a, 0x45, 0xdf, 0xa3], enc("..webm..A_OPUS..V_VP8..")));
const OGG = pad(cat(enc("OggS"), new Uint8Array(24), enc("OpusHead")));
// MP4: ftyp + moov ที่มี hdlr (handler_type ที่ไบต์ +12 จากคำว่า hdlr)
const box = (type: string, body: Uint8Array) => cat([0, 0, (body.length + 8) >> 8, (body.length + 8) & 255], enc(type), body);
const hdlr = (h: string) => box("hdlr", cat(new Uint8Array(8), enc(h), new Uint8Array(12)));
const mp4 = (brand: string, compat: string, ...handlers: string[]) =>
  pad(cat(box("ftyp", cat(enc(brand), [0, 0, 2, 0], enc(compat))), box("moov", cat(...handlers.map((h) => box("trak", hdlr(h)))))));
const MP4 = mp4("M4A ", "M4A isom", "soun");
const MP4_VIDEO = mp4("isom", "isomavc1", "vide", "soun");
// #voice-msg-fail: หัวไฟล์จริงจาก MediaRecorder ของ Chrome (ftyp มี "vp09" ใน compatible brands ทั้งที่เป็นเสียงล้วน)
const CHROME_MP4 = Uint8Array.from(atob("AAAAJGZ0eXBpc29tAAACAGlzb21pc282aXNvMnZwMDltcDQxAAACXW1vb3YAAAB4bXZoZAEAAAAAAAAA5z/yPwAAAADnP/I/AAAD6AAAAAAAAAAAAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAG1dHJhawAAAGh0a2hkAQAAAwAAAADnP/I/AAAAAOc/8j8AAAABAAAAAAAAAAAAAAFBAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABRW1kaWEAAAAsbWRoZAEAAAAAAAAA5z/yPwAAAADnP/I/AAC7gAAAAAAAAAFBVcQAAAAAAC1oZGxyAAAAAAAAAABzb3VuAAAAAAAAAAAAAAAAU291bmRIYW5kbGVyAAAAAORtaW5mAAAAEHNtaGQAAAAAAAAAAAAAACVkaW5mAAAAHWRyZWYAAAAAAAAAAQAAAA11cmwgAAAAAQAAAACnc3RibAAAABBzdHNjAAAAAAAAAAAAAAAQc3R0cwAAAAAAAAAAAAAAFHN0c3oAAAAAAAAAAAAAAAAAAAAQc3RjbwAAAAAAAAAAAAAAW3N0c2QAAAAAAAAAAQAAAEtPcHVzAAAAAAAAAAEAAAAAAAAAAAABABAAAAAAu4AAAAAAABRidHJ0AAAAAAAAAAAAAAAAAAAAE2RPcHMAAQ8AAAC7gAAAAAAAAChtdmV4AAAAIHRyZXgAAAAAAAAAAQAAAAEAAAAAAAAAAAAAAAAAAACMbW9vZgAAABBtZmhkAAAAAAAAAAEAAAB0dHJhZgAAABR0ZmhkAAIAIAAAAAECAAAAAAAAFHRmZHQBAAAA"), (c) => c.charCodeAt(0));

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
async function pair() {
  const a = await mkUser();
  const b = await mkUser();
  await befriend(a, b);
  return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
}
const up = async (uid: string, room: string, body: Uint8Array, dur = 12_000, wave = "AQID") =>
  SELF.fetch(`${ORIGIN}/api/files?room=${encodeURIComponent(room)}&voice=1&dur=${dur}&wave=${wave}`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "application/octet-stream" }, body });

describe("ตรวจชนิดเสียง", () => {
  it("Opus/WebM เสียงล้วน · Ogg Opus · MP4 AAC ผ่าน · มีวิดีโอ/ไฟล์อื่น = ไม่ผ่าน", () => {
    expect(detectVoice(WEBM)).toBe("webm");
    expect(detectVoice(OGG)).toBe("ogg");
    expect(detectVoice(MP4)).toBe("m4a");
    expect(detectVoice(WEBM_VIDEO)).toBeNull();
    expect(detectVoice(MP4_VIDEO)).toBeNull();
    // #voice-msg-fail: Chrome/Android อัด MP4 → ต้องผ่าน (เดิมโดนปัดเพราะ brand vp09) · brand อย่างเดียวไม่ใช่วิดีโอ · ไม่มี track เสียง = ไม่ผ่าน
    expect(String.fromCharCode(...CHROME_MP4.subarray(8, 36))).toContain("vp09");
    expect(detectVoice(CHROME_MP4)).toBe("m4a");
    expect(detectVoice(mp4("isom", "isomiso6iso2vp09mp41", "soun"))).toBe("m4a");
    expect(detectVoice(mp4("isom", "isomiso6iso2vp09mp41", "vide"))).toBeNull();
    expect(detectVoice(mp4("isom", "isom"))).toBeNull();
    expect(detectVoice(pad(cat([0x4d, 0x5a], enc("exe"))))).toBeNull();
    expect(detectVoice(pad(enc("%PDF-1.7")))).toBeNull();
  });
});

describe("ส่ง/เล่น/ถอดเสียง", () => {
  it("อัปโหลด → ข้อความเสียง (ความยาว+คลื่นเสียง) · รายการแชท '🎤 0:12' · ยาวผิด/ชนิดผิด = ปฏิเสธ", async () => {
    const { a, b, room } = await pair();
    const r = await up(a, room, WEBM);
    expect(r.status).toBe(201);
    const meta = (await r.json()) as { key: string; voice?: { dur: number; wave: string } };
    expect(meta.voice).toEqual({ dur: 12_000, wave: "AQID" });
    const stub = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));
    const m = await stub.sendMessage(room, a, { attachments: [meta.key] });
    expect(m.files?.[0].voice?.dur).toBe(12_000);
    const preview = await runInDurableObject(stub, (inst) => (inst as unknown as { lastPreview: () => { text: string } | null }).lastPreview()?.text);
    expect(preview).toBe("🎤 0:12");
    // อีกฝั่งดาวน์โหลดเล่นได้
    const g = await SELF.fetch(`${ORIGIN}/api/files/${meta.key}`, { headers: await headers(b) });
    expect(g.headers.get("Content-Type")).toBe("audio/webm");
    expect((await up(a, room, WEBM, 500)).status).toBe(422); // < 1 วิ
    expect((await up(a, room, WEBM, 400_000)).status).toBe(422); // > 5 นาที
    expect((await up(a, room, WEBM_VIDEO)).status).toBe(415);
    expect((await up(a, room, CHROME_MP4)).status).toBe(201); // #voice-msg-fail: ไฟล์ MP4 จาก Chrome/Android
    expect((await up(a, room, WEBM, 5000, "bad wave!")).status).toBe(422);
  });

  it("#no-24h-limit: บัญชีอายุ 1 นาทีส่งข้อความเสียงได้ (เดิม 403 new_account_files = 'ส่งเสียงไม่สำเร็จ')", async () => {
    const a = await mkUser({ fresh: true });
    const b = await mkUser();
    await befriend(a, b);
    const room = `dm:${await startDm(ctxOf(a), b)}`;
    const res = await up(a, room, WEBM);
    expect(res.status).toBe(201);
  });

  it("นับรวมเพดานไฟล์ต่อวัน (50 MB)", async () => {
    const { a, room } = await pair();
    await env.DB.prepare("INSERT INTO file_usage_daily (day, user_id, bytes, files) VALUES (?, ?, ?, 1)").bind(utcDay(), a, fileLimits(env).dailyBytes).run();
    expect((await up(a, room, WEBM)).status).toBe(429);
  });

  it("#room-stt-turbo: ใช้ภาษาของคนอัดเสียง (ui_locale) · นับโควตาแบบ turbo · ไม่มีภาษาเลย = ค่าเริ่มของแอป (ไม่ให้โมเดลเดา · #stt-spoken-lang)", async () => {
    const { a, b, room } = await pair();
    await env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
    const tr = async (uid: string, key: string) =>
      (await (await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/transcribe`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "application/json" }, body: JSON.stringify({ key }) })).json()) as { text: string };
    await env.DB.prepare("UPDATE profiles SET ui_locale = 'vi' WHERE id = ?").bind(a).run();
    const m1 = (await (await up(a, room, OGG, 30_000)).json()) as { key: string };
    expect((await tr(b, m1.key)).text).toContain("lang=vi"); // ผู้ฟัง (b) กดถอด แต่ใช้ภาษาของ a ผู้อัด
    const u = await env.DB.prepare("SELECT stt_neurons FROM ai_usage_daily WHERE day = ?").bind(utcDay()).first<{ stt_neurons: number }>();
    expect(u!.stt_neurons).toBe(sttTurboNeurons(30));
    await env.DB.prepare("UPDATE profiles SET ui_locale = NULL, locale = NULL WHERE id = ?").bind(a).run();
    const m2 = (await (await up(a, room, OGG, 30_000)).json()) as { key: string };
    expect((await tr(b, m2.key)).text).toContain("lang=th");
  });

  it("ถอดเสียง: กดครั้งแรกเรียก AI ครั้งเดียว ครั้งต่อไป cache · คนนอกห้องถอดไม่ได้ · เพดาน 40% ของโควตา/วัน", async () => {
    const { a, b, room } = await pair();
    await env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
    const meta = (await (await up(a, room, OGG, 30_000)).json()) as { key: string };
    const t = async (uid: string) =>
      SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/transcribe`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "application/json" }, body: JSON.stringify({ key: meta.key }) });
    const r1 = (await (await t(b)).json()) as { text: string; cached: boolean };
    expect(r1).toMatchObject({ cached: false });
    expect(r1.text).toContain("[stt]");
    expect(((await (await t(a)).json()) as { cached: boolean }).cached).toBe(true);
    const u = await env.DB.prepare("SELECT neurons, stt_neurons FROM ai_usage_daily WHERE day = ?").bind(utcDay()).first<{ neurons: number; stt_neurons: number }>();
    expect(u!.stt_neurons).toBeGreaterThan(0);
    expect(u!.neurons).toBe(u!.stt_neurons);
    expect((await t(await mkUser())).status).toBe(403);
    // เกินเพดาน 40% ของวัน
    const meta2 = (await (await up(a, room, OGG, 30_000)).json()) as { key: string };
    await env.DB.prepare("UPDATE ai_usage_daily SET stt_neurons = ? WHERE day = ?").bind(10_000 * STT_SHARE, utcDay()).run();
    const q = await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/transcribe`, { method: "POST", headers: { ...(await headers(b)), "Content-Type": "application/json" }, body: JSON.stringify({ key: meta2.key }) });
    expect(q.status).toBe(429);
    expect(((await q.json()) as { error: string }).error).toBe("transcribe_quota");
  });
});

describe("#esport-voice-play-bug: รหัสเล่นไม่ได้จากเครื่อง → error_daily (ไม่มี UA/ผู้ใช้)", () => {
  it("รหัสในชุดเท่านั้น · บันทึก key = client:voice:<code>:<ext>:<กลุ่มเครื่อง> · ไม่ล็อกอิน = 401", async () => {
    const uid = await mkUser();
    const h = { ...(await headers(uid)), "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131 Mobile" };
    const send = (b: unknown, hh: Record<string, string> = h) => SELF.fetch(`${ORIGIN}/api/client-errors`, { method: "POST", headers: hh, body: JSON.stringify(b) });
    expect((await send({ code: "media_format", ext: "webm" })).status).toBe(200);
    expect((await send({ code: "media_format", ext: "webm" })).status).toBe(200);
    expect((await send({ code: "rm -rf", ext: "webm" })).status).toBe(422);
    expect((await send({ code: "media_format", ext: "exe" })).status).toBe(422);
    expect((await send({ code: "media_format", ext: "webm" }, { "Content-Type": "application/json", Origin: ORIGIN })).status).toBe(401);
    const row = await env.DB.prepare("SELECT count, last_message FROM error_daily WHERE key = ?").bind("client:voice:media_format:webm:android").first<{ count: number; last_message: string }>();
    expect(row).toEqual({ count: 2, last_message: "" });
  });
});
