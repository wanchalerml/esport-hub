/**
 * #stt-correct (superapp-94): เจ้าของเสียงแก้คำถอด · เก็บคู่เฉพาะผู้ยินยอม (ค่าเริ่ม = ไม่เก็บ) · ผู้เยาว์/ไม่ทราบอายุ = ไม่เก็บ
 * ถอน = ลบคู่ทั้งหมด (R2 + D1) · สวิตช์ปิด = ไม่ถาม/ไม่เก็บ · แอดมินตรวจ → คำศัพท์ต่อภาษา → ใช้ตอนถอดครั้งต่อไป · ส่งออกชุดทดสอบ
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { STT_PAIR_CONSENT_VERSION } from "../src/consent/stt-pairs";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { startDm } from "../src/server/services/dm";
import * as P from "../src/server/services/stt-pairs";
import { utcDay } from "../src/server/usage";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => [...x]));
const OGG = cat(enc("OggS"), new Uint8Array(24), enc("OpusHead"), new Uint8Array(64));

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}
async function pair(birth?: string) {
  const a = await mkUser(birth ? { birth, zone: "vn" } : {}); // ผู้เยาว์ไทยต้องผู้ปกครองยินยอมก่อนใช้งาน → ทดสอบผ่านบริการตรงแทน
  const b = await mkUser();
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
  await env.DB.prepare("UPDATE profiles SET ui_locale = 'lo' WHERE id = ?").bind(a).run();
  return { a, b, room: `dm:${await startDm(ctxOf(a), b)}` };
}
const call = async (uid: string, path: string, method: string, body?: unknown) =>
  SELF.fetch(`${ORIGIN}${path}`, { method, headers: await headers(uid), body: body === undefined ? undefined : JSON.stringify(body) });
async function voice(uid: string, room: string) {
  const r = await SELF.fetch(`${ORIGIN}/api/files?room=${encodeURIComponent(room)}&voice=1&dur=4000&wave=AQID`, {
    method: "POST",
    headers: { ...(await headers(uid)), "Content-Type": "application/octet-stream" },
    body: OGG,
  });
  return ((await r.json()) as { key: string }).key;
}
const transcribe = async (uid: string, room: string, key: string) =>
  (await (await call(uid, `/api/rooms/${encodeURIComponent(room)}/transcribe`, "POST", { key })).json()) as { text: string; edited: boolean };
const correct = (uid: string, room: string, key: string, text: string) => call(uid, `/api/rooms/${encodeURIComponent(room)}/transcribe/correct`, "POST", { key, text });
const consent = (uid: string, on: boolean) => call(uid, "/api/stt-pairs/consent", "PUT", { on, consent_version: STT_PAIR_CONSENT_VERSION });
const pairsOf = async (uid: string) =>
  (await env.DB.prepare("SELECT id, r2_key, orig, fixed, lang, review FROM stt_pairs WHERE user_id = ?").bind(uid).all<{ id: string; r2_key: string; orig: string; fixed: string; lang: string; review: string }>()).results;
const reset = () => env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();

describe("แก้คำถอดเสียง", () => {
  it("เจ้าของแก้ได้ · คนอื่นแก้ไม่ได้ · ต้องถอดก่อน · ทุกคนเห็นคำที่แก้ (edited)", async () => {
    await reset();
    const { a, b, room } = await pair();
    const key = await voice(a, room);
    expect((await correct(a, room, key, "ສະບາຍດີ")).status).toBe(409); // ยังไม่ถอด
    expect((await transcribe(b, room, key)).text).toContain("lang=lo");
    expect((await correct(b, room, key, "แก้แทน")).status).toBe(403);
    const r = await correct(a, room, key, "  ສະບາຍດີ   ເພື່ອນ ");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ text: "ສະບາຍດີ ເພື່ອນ", edited: true, stored: false, ask_consent: true });
    expect(await pairsOf(a)).toEqual([]); // ค่าเริ่ม = ไม่เก็บ
    expect(await transcribe(b, room, key)).toMatchObject({ text: "ສະບາຍດີ ເພື່ອນ", edited: true });
    expect((await correct(a, room, key, "   ")).status).toBe(422);
    // กดยินยอมหลังแก้ → ส่งคำเดิมซ้ำ = เก็บคู่นั้น
    expect((await consent(a, true)).status).toBe(200);
    expect(await (await correct(a, room, key, "ສະບາຍດີ ເພື່ອນ")).json()).toMatchObject({ edited: true, stored: true });
    expect(await pairsOf(a)).toHaveLength(1);
    await consent(a, false);
  });

  it("ยินยอมแล้ว = เก็บคู่ (เสียงใน R2 private + คำเดิม/คำแก้) · แก้ซ้ำ = อัปเดตคู่เดิม · ถอน = ลบทั้งหมด", async () => {
    await reset();
    const { a, room } = await pair();
    expect((await consent(a, true)).status).toBe(200);
    const key = await voice(a, room);
    const machine = (await transcribe(a, room, key)).text;
    const r = (await (await correct(a, room, key, "ໄປຕະຫຼາດ")).json()) as { stored: boolean; ask_consent: boolean };
    expect(r).toMatchObject({ stored: true, ask_consent: false });
    let pairs = await pairsOf(a);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ orig: machine, fixed: "ໄປຕະຫຼາດ", lang: "lo", review: "pending" });
    expect(pairs[0].r2_key).toMatch(/^stt\/[0-9a-f-]{36}$/); // ไม่มี user/ห้องในชื่อไฟล์
    expect(await env.VOICE_REC!.get(pairs[0].r2_key)).not.toBeNull();
    await correct(a, room, key, "ໄປຕະຫຼາດເຊົ້າ");
    pairs = await pairsOf(a);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ orig: machine, fixed: "ໄປຕະຫຼາດເຊົ້າ" });
    // #stt-spoken-lang: ถอดใหม่เป็นไทยแล้วแก้อีก = คู่เดิมบันทึกภาษา + คำถอดที่ใช้จริง
    const redo = (await (await call(a, `/api/rooms/${encodeURIComponent(room)}/transcribe`, "POST", { key, lang: "th", replace: true })).json()) as { text: string };
    await correct(a, room, key, "ไปตลาดเช้า");
    pairs = await pairsOf(a);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ orig: redo.text, fixed: "ไปตลาดเช้า", lang: "th", review: "pending" });
    const w = (await (await consent(a, false)).json()) as { deleted: number };
    expect(w.deleted).toBe(1);
    expect(await pairsOf(a)).toEqual([]);
    expect(await env.VOICE_REC!.get(pairs[0].r2_key)).toBeNull();
    expect((await (await call(a, "/api/stt-pairs/consent", "GET")).json()) as { consented: boolean }).toMatchObject({ consented: false });
  });

  it("#brand-aaiixz-chat: เคยยินยอมฉบับชื่อเดิม = ยังใช้ได้ ไม่ถามซ้ำ · คู่บันทึกเลขฉบับที่กดจริง · ฉบับที่ไม่รู้จัก = ถามใหม่", async () => {
    await reset();
    const { a, room } = await pair();
    expect((await consent(a, true)).status).toBe(200);
    const set = (v: string) => env.DB.prepare("UPDATE stt_pair_consent SET consent_version = ? WHERE user_id = ?").bind(v, a).run();
    await set("draft-2026-12-12-stt");
    expect(await (await call(a, "/api/stt-pairs/consent", "GET")).json()).toMatchObject({ consented: true });
    const key = await voice(a, room);
    await transcribe(a, room, key);
    expect(await (await correct(a, room, key, "ໄປຕະຫຼາດ")).json()).toMatchObject({ stored: true, ask_consent: false });
    expect((await env.DB.prepare("SELECT consent_version AS v FROM stt_pairs WHERE user_id = ?").bind(a).all()).results).toEqual([{ v: "draft-2026-12-12-stt" }]);
    await set("draft-older");
    expect(await (await correct(a, room, key, "ໄປ")).json()).toMatchObject({ stored: false, ask_consent: true });
    await consent(a, false);
  });

  it("ผู้เยาว์/ไม่ทราบอายุ/ไทย <20 = ไม่ถาม ไม่เก็บ ยินยอมไม่ได้ (แก้คำยังได้)", async () => {
    await reset();
    for (const birth of [birthForAge(16), birthForAge(17)]) {
      const { a, room } = await pair(birth);
      expect((await consent(a, true)).status).toBe(403);
      const key = await voice(a, room);
      await transcribe(a, room, key);
      expect(await (await correct(a, room, key, "ແກ້")).json()).toMatchObject({ edited: true, stored: false, ask_consent: false });
    }
    // ไทย 19 ปี (ผู้ปกครองยินยอมแล้ว) = ยังนับเป็นผู้เยาว์ตามกติกาสาย
    const th19 = await mkUser();
    await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(birthForAge(19), th19).run();
    expect(await P.shouldAsk(ctxOf(th19), th19)).toBe(false);
    await expect(P.setPairConsent(ctxOf(th19), { on: true, consent_version: STT_PAIR_CONSENT_VERSION })).rejects.toThrow("minor_not_allowed");
    const u = await mkUser({ zone: "vn" }); // ไม่ถามวันเกิดตอนสมัคร (#arena-no-age-step) = ไม่ทราบอายุ
    await env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(u).run();
    expect(await (await call(u, "/api/stt-pairs/consent", "GET")).json()).toMatchObject({ minor: true, available: false });
  });

  it("สวิตช์ปิด (prod) = ไม่ถาม · ยินยอมไม่ได้ · ไม่เก็บแม้เคยยินยอม · ถอนยังทำได้", async () => {
    const off = { ...env, STT_PAIRS_ENABLED: undefined } as unknown as Env;
    const a = await mkUser();
    const ctx = makeCtx(off, a);
    expect(await P.myPairStatus(ctx)).toMatchObject({ enabled: false, available: false });
    expect(P.pairsEnabled(ctx)).toBe(false);
    // จุดตรวจสาธารณะของ smoke หลัง deploy (ไม่ต้องล็อกอิน · ไม่มีข้อมูลผู้ใช้) · เทส = เปิด
    const pub = await SELF.fetch(`${ORIGIN}/api/stt-pairs/enabled`);
    expect(pub.status).toBe(200);
    expect(await pub.json()).toEqual({ enabled: true });
    await expect(P.setPairConsent(ctx, { on: true, consent_version: STT_PAIR_CONSENT_VERSION })).rejects.toThrow("stt_pairs_disabled");
    await P.setPairConsent(makeCtx(env as Env, a), { on: true, consent_version: STT_PAIR_CONSENT_VERSION });
    expect(await P.shouldAsk(ctx, a)).toBe(false);
    expect(await P.storePair(ctx, a, { srcKey: "x", lang: "lo", orig: "a", fixed: "b", durMs: 1, audio: async () => ({ data: OGG.buffer as ArrayBuffer, mime: "audio/ogg" }) })).toEqual({ stored: false });
    expect(await P.setPairConsent(ctx, { on: false })).toMatchObject({ ok: true });
  });
});

describe("แอดมิน: ตรวจคู่ → ชุดทดสอบ + คำศัพท์ช่วยถอดเสียง", () => {
  it("ไม่ใช่แอดมิน = 403 · approve = คำที่แก้เข้า stt_vocab · ถูกแก้ ≥ 2 ครั้ง = ใช้เป็น initial_prompt ตอนถอดภาษานั้น · export", async () => {
    await reset();
    const admin = await mkUser({ admin: true });
    const { a, b, room } = await pair();
    expect((await call(a, "/api/admin/stt-pairs", "GET")).status).toBe(403);
    await consent(a, true);
    const word = `ທົດສອບ${Math.random().toString(36).slice(2, 6)}`;
    for (let i = 0; i < 2; i++) {
      const key = await voice(a, room);
      await transcribe(a, room, key);
      await correct(a, room, key, `ຂ້ອຍໄປ ${word}`);
    }
    const list = (await (await call(admin, "/api/admin/stt-pairs?review=pending", "GET")).json()) as { pairs: { id: string; fixed: string; user_id?: string }[] };
    const mine = list.pairs.filter((p) => p.fixed.includes(word));
    expect(mine).toHaveLength(2);
    expect(mine[0].user_id).toBeUndefined(); // ไม่เปิดตัวตนผู้อัดในหน้าตรวจ
    const audio = await call(admin, `/api/admin/stt-pairs/${mine[0].id}/audio`, "GET");
    expect(audio.status).toBe(200);
    expect(audio.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await call(a, `/api/admin/stt-pairs/${mine[0].id}/audio`, "GET")).status).toBe(403);
    for (const p of mine) expect((await call(admin, `/api/admin/stt-pairs/${p.id}/review`, "POST", { verdict: "approved" })).status).toBe(200);
    expect(await P.vocabFor(env.DB, "lo")).toContain(word.toLowerCase());
    // ถอดครั้งต่อไปของภาษาลาวส่งคำศัพท์ไปด้วย (ตัวจำลองบอกจำนวนคำ)
    const k3 = await voice(a, room);
    expect((await transcribe(b, room, k3)).text).toMatch(/lang=lo vocab=\d+/);
    const ex = (await (await call(admin, "/api/admin/stt-pairs/export?lang=lo", "GET")).json()) as { pairs: { id: string; reference: string; audio_path: string }[] };
    expect(ex.pairs.find((p) => p.id === mine[0].id)).toMatchObject({ reference: `ຂ້ອຍໄປ ${word}`, audio_path: `/chat/api/admin/stt-pairs/${mine[0].id}/audio` });
  });

  it("คำที่แก้: ตัดคำลาว/ไทยได้ · ไม่นับตัวเลข/คำเดิม", () => {
    expect(P.correctedWords("ໄປ ຕະຫຼາດ 12", "ໄປ ຕະຫຼາດເຊົ້າ 15", "lo")).not.toContain("15");
    expect(P.correctedWords("ผมต้องการ 2 ซื้อ", "ผมต้องการสองซื้อ", "th")).toContain("สอง");
    expect(P.correctedWords("hello world", "hello world", "en")).toEqual([]);
  });
});
