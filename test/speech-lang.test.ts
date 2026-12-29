/**
 * #stt-spoken-lang (issue #232): ภาษาที่พูด ≠ ภาษาเมนู · ตั้งเอง → ข้อความที่พิมพ์เองในห้อง → ภาษาเมนู
 * ถอดใหม่เป็นภาษาอื่น: เจ้าของเท่านั้น · แทนของเดิมให้ทุกคน · โควตาเดิม + จำกัดต่อคลิป · คำที่แก้เองไม่ถูกทับโดยไม่ถาม
 */
import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { scriptOf, typedLang } from "../src/lib/typed-lang";
import { createSession } from "../src/server/auth/session";
import { startDm } from "../src/server/services/dm";
import { spokenLang } from "../src/server/services/speech-lang";
import { sttLangFor } from "../src/server/services/support-voice";
import { runWhisper, STT_REDO_MAX, STT_SHARE, STT_USER_SECONDS } from "../src/server/translate/stt";
import type { Env } from "../src/server/env";
import { utcDay } from "../src/server/usage";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const OGG = Uint8Array.from([...enc("OggS"), ...new Uint8Array(24), ...enc("OpusHead"), ...new Uint8Array(64)]);
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}
const call = async (uid: string, path: string, method: string, body?: unknown) => SELF.fetch(`${ORIGIN}${path}`, { method, headers: await headers(uid), body: body === undefined ? undefined : JSON.stringify(body) });
async function pair(menu: string) {
  const a = await mkUser();
  const b = await mkUser();
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
  await env.DB.prepare("UPDATE profiles SET ui_locale = ? WHERE id = ?").bind(menu, a).run();
  await env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  return { a, b, room, stub: env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)) };
}
async function voice(uid: string, room: string, dur = 4000) {
  const r = await SELF.fetch(`${ORIGIN}/api/files?room=${encodeURIComponent(room)}&voice=1&dur=${dur}&wave=AQID`, { method: "POST", headers: { ...(await headers(uid)), "Content-Type": "application/octet-stream" }, body: OGG });
  return ((await r.json()) as { key: string }).key;
}
type R = { text: string; error?: string; cached: boolean; edited: boolean; lang: string };
const post = (uid: string, room: string, body: unknown) => call(uid, `/api/rooms/${encodeURIComponent(room)}/transcribe`, "POST", body);
const tr = async (uid: string, room: string, body: unknown) => (await (await post(uid, room, body)).json()) as R;
const setLang = (uid: string, lang: string | null) => call(uid, "/api/me/speech-lang", "PUT", { lang });

describe("เดาจากตัวอักษร", () => {
  it("ชัด = ภาษา · สั้น/ปนกัน/ละติน/ญี่ปุ่น = ข้าม · ไปดูข้อความก่อนหน้า", () => {
    expect(scriptOf("คืนนี้เล่นกันไหม")).toBe("th");
    expect(scriptOf("ໄປກິນເຂົ້າ")).toBe("lo");
    expect(scriptOf("오늘 같이 할래?")).toBe("ko");
    expect(scriptOf("今晚一起玩吗")).toBe("zh-Hans");
    for (const t of ["", "ค่", "555", "hello there", "tối nay chơi không", "https://a.co/กกกกกก", "@somchai", "play ranked tonight ครับ", "今日はゲームする"]) expect(scriptOf(t), t).toBeNull();
    expect(typedLang(["ok", "gg", "มาเลยเพื่อน", "ສະບາຍດີ"])).toBe("th");
    expect(typedLang(["ok", "lol"])).toBeNull();
  });
});

describe("ภาษาที่ส่งให้ตัวถอดเสียง", () => {
  it("เมนูอังกฤษ + พิมพ์ไทย → th · ข้อความของคนอื่น/ที่ลบ/ที่ส่งต่อไม่นับ · ไม่มีข้อความ → ภาษาเมนู", async () => {
    const { a, b, room, stub } = await pair("en");
    await stub.sendMessage(room, b, { content: "ສະບາຍດີ ເພື່ອນ" });
    expect((await tr(b, room, { key: await voice(a, room) })).text).toContain("lang=en");
    const gone = await stub.sendMessage(room, a, { content: "오늘 같이 할래" });
    await runInDurableObject(stub, (_i, s) => void s.storage.sql.exec("UPDATE messages SET deleted_at = 1 WHERE id = ?", gone.id));
    const fwd = await stub.sendMessage(room, a, { content: "今晚一起玩吗" });
    await runInDurableObject(stub, (_i, s) => void s.storage.sql.exec("UPDATE messages SET forwarded = 1 WHERE id = ?", fwd.id));
    expect((await tr(b, room, { key: await voice(a, room) })).text).toContain("lang=en");
    await stub.sendMessage(room, a, { content: "เดี๋ยวโทรหานะ" });
    await stub.sendMessage(room, a, { content: "ok" });
    const r = await tr(b, room, { key: await voice(a, room) });
    expect(r.text).toContain("lang=th");
    expect(r.lang).toBe("th");
  });

  it("เมนูไทย + พิมพ์ไทย + ตั้งพูดลาว → lo · กลับเป็นอัตโนมัติ → th · ค่าผิด = 422 · ไม่ล็อกอิน = 401", async () => {
    const { a, room, stub } = await pair("th");
    await stub.sendMessage(room, a, { content: "เดี๋ยวโทรหานะ" });
    expect((await setLang(a, "lo")).status).toBe(200);
    expect(await (await call(a, "/api/me/speech-lang", "GET")).json()).toEqual({ lang: "lo" });
    expect((await tr(a, room, { key: await voice(a, room) })).text).toContain("lang=lo");
    expect((await setLang(a, "xx")).status).toBe(422);
    expect((await setLang(a, null)).status).toBe(200);
    expect((await tr(a, room, { key: await voice(a, room) })).text).toContain("lang=th");
    expect((await SELF.fetch(`${ORIGIN}/api/me/speech-lang`)).status).toBe(401);
  });

  it("ผู้ช่วย AI ใช้ลำดับเดียวกัน · คำที่มาจากการถอดเสียง/ไม่รู้ที่มา ไม่นับเป็นข้อความที่พิมพ์", async () => {
    const id = await mkUser();
    const c = ctxOf(id);
    await env.DB.prepare("INSERT INTO support_threads (id, user_id, status, last_at, created_at) VALUES (?, ?, 'ai', 0, 0)").bind(`t-${id}`, id).run();
    const say = (content: string, spoken: number | null, at: number) => env.DB.prepare("INSERT INTO support_messages (id, thread_id, role, content, created_at, spoken) VALUES (?, ?, 'user', ?, ?, ?)").bind(crypto.randomUUID(), `t-${id}`, content, at, spoken).run();
    await say("ສະບາຍດີ ເພື່ອນ", 1, 3);
    await say("오늘 같이 할래", null, 2);
    expect(await sttLangFor(c, id, "en")).toBe("en");
    await say("เปลี่ยนรูปยังไง", 0, 1);
    expect(await sttLangFor(c, id, "en")).toBe("th");
    await env.DB.prepare("UPDATE profiles SET speech_lang = 'vi' WHERE id = ?").bind(id).run();
    expect(await sttLangFor(c, id, "en")).toBe("vi");
    expect(await spokenLang(env.DB, "no-such-user")).toBe("th"); // ไม่มีวันปล่อยว่าง
  });

  it("ตัวที่ระบุภาษาได้ล้ม = error (ไม่ตกไปตัวที่เดาภาษาเอง) เมื่อผลต้องเก็บถาวร", async () => {
    const used: string[] = [];
    const e = { AI: { run: async (m: string) => (used.push(m), m.includes("turbo") ? Promise.reject(new Error("bad input")) : { text: "guess" }) } } as unknown as Env;
    await expect(runWhisper(e, new ArrayBuffer(8), { lang: "th", strict: true })).rejects.toThrow("ai_failed");
    expect(used).toHaveLength(1);
  });
});

describe("ภาษาไม่ตรง → ถอดใหม่", () => {
  it("เจ้าของเลือกไทย = แทนของเดิมให้ทุกคน + จำไว้ครั้งต่อไป + นับโควตา · ภาษาเดิมซ้ำ = ไม่เสียโควตา", async () => {
    const { a, b, room } = await pair("en");
    const key = await voice(a, room, 30_000);
    expect((await tr(b, room, { key })).text).toContain("lang=en");
    const secs = async () => (await env.DB.prepare("SELECT seconds FROM stt_user_daily WHERE user_id = ? AND day = ?").bind(a, utcDay()).first<{ seconds: number }>())?.seconds ?? 0;
    expect(await secs()).toBe(0); // b เป็นคนกด
    const r = await tr(a, room, { key, lang: "th" });
    expect(r).toMatchObject({ cached: false, edited: false, lang: "th" });
    expect(r.text).toContain("lang=th");
    expect(await secs()).toBe(30);
    expect(await tr(b, room, { key })).toMatchObject({ cached: true, text: r.text, lang: "th" });
    expect(await tr(a, room, { key, lang: "th" })).toMatchObject({ cached: true });
    expect(await secs()).toBe(30);
    expect((await tr(a, room, { key: await voice(a, room) })).text).toContain("lang=th"); // จำแล้ว
  });

  it("ไม่ใช่เจ้าของ 403 · ภาษาไม่รู้จัก 422 · ยังไม่เคยถอด 409 · เต็มโควตาคน/ระบบ 429 = ของเดิมอยู่ครบ ไม่เสียจำนวนครั้ง ไม่จำภาษา", async () => {
    const { a, b, room, stub } = await pair("en");
    const key = await voice(a, room);
    expect((await post(a, room, { key, lang: "th" })).status).toBe(409);
    const first = (await tr(a, room, { key })).text;
    expect((await post(b, room, { key, lang: "th" })).status).toBe(403);
    await expect(runInDurableObject(stub, (i) => (i as unknown as { transcribeFile: (...x: unknown[]) => Promise<unknown> }).transcribeFile(room, b, key, { lang: "th" }))).rejects.toThrow("not_voice_owner"); // DO ตรวจเองด้วย
    expect((await post(a, room, { key, lang: "ja" })).status).toBe(422);
    expect((await post(await mkUser(), room, { key, lang: "th" })).status).toBe(403);
    await env.DB.prepare("UPDATE stt_user_daily SET seconds = ? WHERE user_id = ?").bind(STT_USER_SECONDS, a).run();
    expect(await tr(a, room, { key, lang: "th" })).toMatchObject({ error: "transcribe_user_limit" });
    await env.DB.prepare("UPDATE stt_user_daily SET seconds = 0 WHERE user_id = ?").bind(a).run();
    await env.DB.prepare("UPDATE ai_usage_daily SET stt_neurons = ? WHERE day = ?").bind(10_000 * STT_SHARE, utcDay()).run();
    expect(await tr(a, room, { key, lang: "th" })).toMatchObject({ error: "transcribe_quota" });
    await env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
    expect((await tr(b, room, { key })).text).toBe(first);
    expect(await (await call(a, "/api/me/speech-lang", "GET")).json()).toEqual({ lang: null });
    for (const lang of ["th", "lo", "ko", "vi"].slice(0, STT_REDO_MAX)) expect((await post(a, room, { key, lang })).status, lang).toBe(200);
    expect(await tr(a, room, { key, lang: "en" })).toMatchObject({ error: "transcribe_redo_limit" });
  });

  it("คำที่เจ้าของแก้เอง: ไม่ยืนยัน = ไม่ถูกทับ · ยืนยัน = แทน · ยอดรายสัปดาห์ย้ายไปภาษาใหม่", async () => {
    const { a, b, room } = await pair("en");
    const key = await voice(a, room);
    await tr(a, room, { key });
    await call(a, `/api/rooms/${encodeURIComponent(room)}/transcribe/correct`, "POST", { key, text: "ไปกินข้าวกัน" });
    const n = async (lang: string) => (await env.DB.prepare("SELECT sum(transcribed_n) AS t, sum(corrected_n) AS c FROM stt_weekly WHERE lang = ?").bind(lang).first<{ t: number; c: number }>())!;
    const [en0, th0] = [await n("en"), await n("th")];
    const no = await post(a, room, { key, lang: "th" });
    expect(no.status).toBe(409);
    expect(await no.json()).toMatchObject({ error: "transcript_edited" });
    expect(await tr(b, room, { key })).toMatchObject({ text: "ไปกินข้าวกัน", edited: true });
    expect(await tr(a, room, { key, lang: "th", replace: true })).toMatchObject({ edited: false, lang: "th" });
    expect((await tr(b, room, { key })).text).toContain("lang=th");
    expect(await n("en")).toEqual({ t: en0.t - 1, c: en0.c - 1 });
    expect((await n("th")).t).toBe((th0.t ?? 0) + 1);
  });

  it("กดซ้อนกันหลายครั้ง: ไม่เกินเพดานต่อคลิป", async () => {
    const { a, room, stub } = await pair("en");
    const key = await voice(a, room);
    await tr(a, room, { key });
    const all = await Promise.all(["th", "lo", "ko", "vi", "zh-Hans"].map((lang) => post(a, room, { key, lang }).then((r) => r.status)));
    expect(all.filter((s) => s === 200).length).toBeLessThanOrEqual(STT_REDO_MAX);
    const redo = await runInDurableObject(stub, (_i, s) => s.storage.sql.exec<{ redo: number }>("SELECT redo FROM transcripts WHERE key = ?", key).one().redo);
    expect(redo).toBeLessThanOrEqual(STT_REDO_MAX);
  });
});
