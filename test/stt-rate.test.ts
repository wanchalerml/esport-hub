/**
 * #stt-correct-rate (superapp-95): นับ % ข้อความเสียงที่ถูกแก้ ต่อภาษา ต่อสัปดาห์ + CER โดยประมาณ
 * ตัวเลขอย่างเดียว · นับแม้ไม่ยินยอม/ไม่เก็บคู่ · แก้ซ้ำ/แก้กลับ = ปรับตัวนับ ไม่นับซ้ำ · แอดมินเท่านั้น
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { startDm } from "../src/server/services/dm";
import * as S from "../src/server/services/stt-stats";
import { utcDay } from "../src/server/usage";
import { ctxOf, mkUser } from "./helpers";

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
const reset = () => env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
const row = async (lang: string) =>
  (await env.DB.prepare("SELECT * FROM stt_weekly WHERE week = ? AND lang = ?").bind(S.weekOf(Date.now()), lang).first<Record<string, number>>()) ?? {
    voice_n: 0, transcribed_n: 0, corrected_n: 0, hyp_chars: 0, fix_hyp_chars: 0, fix_ref_chars: 0, edit_chars: 0,
  };
const diff = (a: Record<string, number>, b: Record<string, number>) =>
  Object.fromEntries(["voice_n", "transcribed_n", "corrected_n", "fix_ref_chars", "edit_chars"].map((k) => [k, (b[k] ?? 0) - (a[k] ?? 0)]));

describe("อัตราแก้คำถอดเสียง", () => {
  it("ส่ง/ถอด/แก้ = นับต่อคลิป · ไม่ยินยอม (ไม่เก็บคู่) ก็นับ · แก้ซ้ำปรับระยะ · แก้กลับ = ถอน · ถอดซ้ำ (cache) ไม่นับ", async () => {
    await reset();
    const { a, b, room } = await pair();
    const before = await row("lo");
    const k1 = await voice(a, room);
    const k2 = await voice(a, room);
    const m1 = (await transcribe(b, room, k1)).text;
    await transcribe(a, room, k1); // cache → ไม่นับซ้ำ
    await transcribe(a, room, k2);
    expect(diff(before, await row("lo"))).toMatchObject({ voice_n: 2, transcribed_n: 2, corrected_n: 0 });
    const r = (await (await correct(a, room, k1, "ສະບາຍດີ")).json()) as { stored: boolean };
    expect(r.stored).toBe(false); // ไม่ได้ยินยอม = ไม่เก็บคู่ แต่ยังนับ
    let d = diff(before, await row("lo"));
    expect(d).toMatchObject({ corrected_n: 1, fix_ref_chars: Array.from("ສະບາຍດີ").length, edit_chars: S.editDistance(m1, "ສະບາຍດີ") });
    await correct(a, room, k1, "ສະບາຍດີ ເພື່ອນ"); // แก้ซ้ำ = คลิปเดิม
    d = diff(before, await row("lo"));
    expect(d).toMatchObject({ corrected_n: 1, edit_chars: S.editDistance(m1, "ສະບາຍດີ ເພື່ອນ") });
    await correct(a, room, k1, "ສະບາຍດີ ເພື່ອນ"); // ไม่เปลี่ยน = ไม่นับ
    expect(diff(before, await row("lo")).corrected_n).toBe(1);
    await correct(a, room, k1, m1); // แก้กลับเท่าเครื่องถอด = ไม่ใช่คำแก้
    expect(diff(before, await row("lo"))).toMatchObject({ corrected_n: 0, edit_chars: 0, fix_ref_chars: 0 });
  });

  it("หน้าแอดมิน: 8 สัปดาห์ · % ถูกแก้ + CER · ไม่มีเนื้อความ/ไอดี · คนทั่วไป 403", async () => {
    await reset();
    const { a, b, room } = await pair();
    const k = await voice(a, room);
    await transcribe(a, room, k);
    await correct(a, room, k, "ໄປຕະຫຼາດ");
    await env.DB.prepare("INSERT OR IGNORE INTO app_admins (user_id, created_at) VALUES (?, 0)").bind(b).run();
    expect((await call(a, "/api/admin/stt-rate", "GET")).status).toBe(403);
    const res = await call(b, "/api/admin/stt-rate", "GET");
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain("ໄປຕະຫຼາດ");
    expect(raw).not.toContain(a);
    const j = JSON.parse(raw) as Awaited<ReturnType<typeof S.sttRate>>;
    expect(j.weeks).toHaveLength(8);
    expect(j.weeks[7]).toBe(S.weekOf(Date.now()));
    expect(j.langs).toContain("lo");
    const c = j.cells.find((x) => x.lang === "lo" && x.week === j.weeks[7])!;
    expect(c.corrected).toBeGreaterThan(0);
    expect(c.rate).toBeGreaterThan(0);
    expect(c.cer_fixed).toBeGreaterThan(0);
    expect(j.baseline.cer.lo).toBe(99.8);
  });

  it("weekOf = จันทร์เวลาไทย · editDistance · toCell", () => {
    expect(S.weekOf(Date.parse("2026-12-13T16:59:00Z"))).toBe("2026-12-07"); // อาทิตย์ 23:59 ไทย
    expect(S.weekOf(Date.parse("2026-12-13T17:00:00Z"))).toBe("2026-12-14"); // จันทร์ 00:00 ไทย
    expect(S.editDistance("ສະບາຍດີ", "ສະບາຍດີ")).toBe(0);
    expect(S.editDistance("kitten", "sitting")).toBe(3);
    expect(S.editDistance("", "abc")).toBe(3);
    const c = S.toCell({ week: "w", lang: "lo", voice_n: 10, transcribed_n: 10, corrected_n: 2, hyp_chars: 100, fix_hyp_chars: 20, fix_ref_chars: 25, edit_chars: 10 });
    expect(c).toMatchObject({ rate: 20, cer_fixed: 40, cer_est: 9.5 });
    expect(S.toCell({ week: "w", lang: "th", voice_n: 1, transcribed_n: 0, corrected_n: 0, hyp_chars: 0, fix_hyp_chars: 0, fix_ref_chars: 0, edit_chars: 0 }).rate).toBeNull();
  });
});
