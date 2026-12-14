/**
 * #lao-record-verify: หน้าอัดเสียงลาวด้วยลิงก์เชิญ · ผู้อ่านกด ถูก/แก้คำ → เข้าชุดทดสอบลาวทันที (approved, source lab)
 * แอดมินสุ่มตรวจ (spot) · ต้องยินยอม + ≥ 18 · สวิตช์ปิด = อัดไม่ได้ · ลิงก์หมดอายุ/ถอน = 404 · ถอนยินยอม = ลบทั้งคู่และร่าง
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { STT_PAIR_CONSENT_VERSION } from "../src/consent/stt-pairs";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { LAO_SCRIPT } from "../src/server/stt-lab/lao-script";
import { TH_SCRIPT } from "../src/server/stt-lab/th-script";
import * as L from "../src/server/services/stt-lab";
import { utcDay } from "../src/server/usage";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const enc = (s: string) => new TextEncoder().encode(s);
const OGG = Uint8Array.from([...enc("OggS"), ...new Uint8Array(24), ...enc("OpusHead"), ...new Uint8Array(64)]);

async function headers(uid: string, type = "application/json") {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": type };
}
const call = async (uid: string, path: string, method: string, body?: unknown) =>
  SELF.fetch(`${ORIGIN}${path}`, { method, headers: await headers(uid), body: body === undefined ? undefined : JSON.stringify(body) });
const take = async (uid: string, token: string, script: string, dur = 3000, type = "audio/ogg") =>
  SELF.fetch(`${ORIGIN}/api/voice-lab/${token}/take?script=${script}&dur=${dur}`, { method: "POST", headers: await headers(uid, type), body: OGG });
const reset = () => env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();

async function invite(days?: number) {
  const admin = await mkUser({ admin: true });
  const r = (await (await call(admin, "/api/admin/voice-lab/invites", "POST", { label: "ผู้อ่านลาว", days })).json()) as { id: string; path: string };
  return { admin, id: r.id, token: r.path.split("/").pop()! };
}
async function reader() {
  const u = await mkUser({ zone: "la" });
  await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(birthForAge(30), u).run();
  return u;
}

describe("หน้าอัดเสียงลาว (ลิงก์เชิญ)", () => {
  it("ลิงก์ = token 22 ตัว · ไม่ใช่แอดมินสร้างไม่ได้ · ลิงก์ผิด/ถอนแล้ว/หมดอายุ = 404", async () => {
    const { admin, id, token } = await invite();
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const u = await reader();
    expect((await call(u, "/api/admin/voice-lab/invites", "POST", { label: "x" })).status).toBe(403);
    expect((await call(u, "/api/admin/voice-lab/invites", "GET")).status).toBe(403);
    const st = (await (await call(u, `/api/voice-lab/${token}`, "GET")).json()) as { items: unknown[]; consented: boolean; minor: boolean; enabled: boolean };
    expect(st).toMatchObject({ enabled: true, minor: false, consented: false });
    expect(st.items).toHaveLength(LAO_SCRIPT.length);
    expect((await call(u, `/api/voice-lab/${"x".repeat(22)}`, "GET")).status).toBe(404);
    const list = (await (await call(admin, "/api/admin/voice-lab/invites", "GET")).json()) as { invites: Record<string, unknown>[] };
    expect(list.invites.find((i) => i.id === id)).not.toHaveProperty("token_hash"); // ไม่คืน hash/token
    expect((await call(admin, `/api/admin/voice-lab/invites/${id}`, "DELETE")).status).toBe(200);
    expect((await call(u, `/api/voice-lab/${token}`, "GET")).status).toBe(404);
    const old = await invite(1);
    await env.DB.prepare("UPDATE stt_lab_invites SET expires_at = 1 WHERE id = ?").bind(old.id).run();
    expect((await call(u, `/api/voice-lab/${old.token}`, "GET")).status).toBe(404);
  });

  it("ต้องยินยอมก่อน · ผู้เยาว์/ไม่ทราบอายุอัดไม่ได้", async () => {
    await reset();
    const { token } = await invite();
    const u = await reader();
    expect((await take(u, token, LAO_SCRIPT[0].id)).status).toBe(403); // ยังไม่ยินยอม
    const teen = await mkUser({ zone: "la" });
    await env.DB.prepare("UPDATE profiles SET birth_date = ? WHERE id = ?").bind(birthForAge(16), teen).run();
    expect((await call(teen, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION })).status).toBe(403);
    expect((await take(teen, token, LAO_SCRIPT[0].id)).status).toBe(403);
    expect(await (await call(teen, `/api/voice-lab/${token}`, "GET")).json()).toMatchObject({ minor: true });
    const unk = await mkUser({ zone: "la" });
    await env.DB.prepare("UPDATE profiles SET birth_date = NULL WHERE id = ?").bind(unk).run();
    expect((await take(unk, token, LAO_SCRIPT[0].id)).status).toBe(403);
  });

  it("อัด → ถอดลาว → ถูก (ใช้คำเดิม) / แก้คำ → stt_pairs approved source lab · ตรวจชนิด/ความยาว · ทิ้งร่างได้", async () => {
    await reset();
    const { token, id } = await invite();
    const u = await reader();
    expect((await call(u, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION })).status).toBe(200);
    const [l1, l2, l3] = LAO_SCRIPT;
    expect((await take(u, token, "nope")).status).toBe(422);
    expect((await take(u, token, l1.id, 3000, "text/plain")).status).toBe(415);
    expect((await take(u, token, l1.id, 100)).status).toBe(422);
    const t1 = (await (await take(u, token, l1.id)).json()) as { draft_id: string; text: string };
    expect(t1.text).toContain("lang=lo");
    expect((await call(u, `/api/voice-lab/${token}/confirm`, "POST", { draft_id: t1.draft_id, text: "" })).status).toBe(200);
    const t2 = (await (await take(u, token, l2.id)).json()) as { draft_id: string };
    expect(await (await call(u, `/api/voice-lab/${token}/confirm`, "POST", { draft_id: t2.draft_id, text: `  ${l2.ref}  ` })).json()).toMatchObject({ ok: true, edited: true });
    const t3 = (await (await take(u, token, l3.id)).json()) as { draft_id: string };
    expect((await call(u, `/api/voice-lab/${token}/draft/${t3.draft_id}`, "DELETE")).status).toBe(200);
    const other = await reader();
    await call(other, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION });
    expect((await call(other, `/api/voice-lab/${token}/confirm`, "POST", { draft_id: t2.draft_id })).status).toBe(404);
    const rows = (
      await env.DB.prepare("SELECT script_id, orig, fixed, review, source, lang FROM stt_pairs WHERE user_id = ? ORDER BY script_id").bind(u).all<Record<string, string>>()
    ).results;
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.script_id === l1.id)).toMatchObject({ orig: t1.text, fixed: t1.text, review: "approved", source: "lab", lang: "lo" });
    expect(rows.find((r) => r.script_id === l2.id)).toMatchObject({ fixed: l2.ref });
    expect((await env.DB.prepare("SELECT count(*) AS n FROM stt_lab_drafts WHERE user_id = ?").bind(u).first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT uses FROM stt_lab_invites WHERE id = ?").bind(id).first<{ uses: number }>())!.uses).toBe(2);
    const st = (await (await call(u, `/api/voice-lab/${token}`, "GET")).json()) as { items: { id: string; done: boolean }[] };
    expect(st.items.filter((i) => i.done).map((i) => i.id).sort()).toEqual([l1.id, l2.id].sort());
    // ร่างค้าง → ถอนยินยอม = ลบคู่ + ร่าง + ไฟล์เสียง
    const t4 = (await (await take(u, token, l3.id)).json()) as { draft_id: string };
    const key = (await env.DB.prepare("SELECT r2_key FROM stt_lab_drafts WHERE id = ?").bind(t4.draft_id).first<{ r2_key: string }>())!.r2_key;
    await call(u, "/api/stt-pairs/consent", "PUT", { on: false });
    expect((await env.DB.prepare("SELECT count(*) AS n FROM stt_pairs WHERE user_id = ?").bind(u).first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM stt_lab_drafts WHERE user_id = ?").bind(u).first<{ n: number }>())!.n).toBe(0);
    expect(await env.VOICE_REC!.get(key)).toBeNull();
  });

  it("สุ่มตรวจ: spot rate 1 = เข้าแท็บ spot · แอดมินกดตรวจแล้วออกจาก spot · rate 0 = ไม่สุ่ม", async () => {
    await reset();
    const { admin, token } = await invite();
    const u = await reader();
    await call(u, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION });
    const ctx1 = makeCtx({ ...env, STT_LAB_SPOT_RATE: "1" } as unknown as Env, u);
    const d = await L.labTake(ctx1, token, { scriptId: LAO_SCRIPT[5].id, durMs: 2000, mime: "audio/ogg", audio: OGG.slice().buffer });
    await L.labConfirm(ctx1, token, { draft_id: d.draft_id });
    const ctx0 = makeCtx({ ...env, STT_LAB_SPOT_RATE: "0" } as unknown as Env, u);
    const d0 = await L.labTake(ctx0, token, { scriptId: LAO_SCRIPT[6].id, durMs: 2000, mime: "audio/ogg", audio: OGG.slice().buffer });
    await L.labConfirm(ctx0, token, { draft_id: d0.draft_id });
    const spot = (await (await call(admin, "/api/admin/stt-pairs?review=spot", "GET")).json()) as { pairs: { id: string; source: string }[]; counts: Record<string, number> };
    expect(spot.pairs.map((p) => p.id)).toContain(d.draft_id);
    expect(spot.pairs.map((p) => p.id)).not.toContain(d0.draft_id);
    expect(spot.counts.spot).toBeGreaterThan(0);
    expect((await call(admin, `/api/admin/stt-pairs/${d.draft_id}/review`, "POST", { verdict: "approved" })).status).toBe(200);
    const after = (await (await call(admin, "/api/admin/stt-pairs?review=spot", "GET")).json()) as { pairs: { id: string }[] };
    expect(after.pairs.map((p) => p.id)).not.toContain(d.draft_id);
    const ex = (await (await call(admin, "/api/admin/stt-pairs/export?lang=lo", "GET")).json()) as { pairs: { id: string; source: string; script_id: string }[] };
    expect(ex.pairs.find((p) => p.id === d0.draft_id)).toMatchObject({ source: "lab", script_id: LAO_SCRIPT[6].id });
  });

  it("สวิตช์ปิด = อัดไม่ได้ · cron ลบร่างเกิน 1 วัน", async () => {
    await reset();
    const { token } = await invite();
    const u = await reader();
    await call(u, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION });
    const off = makeCtx({ ...env, STT_PAIRS_ENABLED: undefined } as unknown as Env, u);
    expect(await L.labStatus(off, token)).toMatchObject({ enabled: false });
    await expect(L.labTake(off, token, { scriptId: LAO_SCRIPT[0].id, durMs: 2000, mime: "audio/ogg", audio: OGG.slice().buffer })).rejects.toThrow("stt_pairs_disabled");
    const d = (await (await take(u, token, LAO_SCRIPT[1].id)).json()) as { draft_id: string };
    await env.DB.prepare("UPDATE stt_lab_drafts SET created_at = 1 WHERE id = ?").bind(d.draft_id).run();
    expect(await L.purgeLabDrafts(makeCtx(env as Env, null))).toBeGreaterThanOrEqual(1);
    expect(await env.DB.prepare("SELECT id FROM stt_lab_drafts WHERE id = ?").bind(d.draft_id).first()).toBeNull();
  });
});

describe("หน้าอัดเสียงไทย (#kool-voice-short · ชุดวัดผู้ช่วยเสียง)", () => {
  it("สคริปต์ 40 ประโยค: msg 20 + cmd 20 · id ไม่ซ้ำ · มีอักษรไทยทุกข้อ", () => {
    expect(TH_SCRIPT).toHaveLength(40);
    expect(new Set(TH_SCRIPT.map((l) => l.id)).size).toBe(40);
    expect(TH_SCRIPT.filter((l) => l.cat === "msg")).toHaveLength(20);
    expect(TH_SCRIPT.filter((l) => l.cat === "cmd")).toHaveLength(20);
    for (const l of TH_SCRIPT) expect(l.ref, l.id).toMatch(/[ก-๛]/);
  });
  it("ลิงก์ lang=th ได้สคริปต์ไทย · ลิงก์เดิม/ไม่ระบุ = ลาว · สคริปต์ข้ามภาษาไม่ได้ · ถอดด้วย lang ของลิงก์", async () => {
    await reset();
    const admin = await mkUser({ admin: true });
    const mk = async (lang?: string) => {
      const r = (await (await call(admin, "/api/admin/voice-lab/invites", "POST", { label: "ผู้อ่านไทย", lang })).json()) as { lang: string; path: string };
      return { lang: r.lang, token: r.path.split("/").pop()! };
    };
    const th = await mk("th");
    const def = await mk();
    const bad = await mk("xx");
    expect([th.lang, def.lang, bad.lang]).toEqual(["th", "lo", "lo"]);
    const u = await reader();
    const st = (await (await call(u, `/api/voice-lab/${th.token}`, "GET")).json()) as { lang: string; items: { id: string; cat: string }[] };
    expect(st.lang).toBe("th");
    expect(st.items.map((i) => i.id)).toEqual(TH_SCRIPT.map((l) => l.id));
    expect(((await (await call(u, `/api/voice-lab/${def.token}`, "GET")).json()) as { lang: string }).lang).toBe("lo");
    await call(u, "/api/stt-pairs/consent", "PUT", { on: true, consent_version: STT_PAIR_CONSENT_VERSION });
    expect((await take(u, th.token, LAO_SCRIPT[0].id)).status).toBe(422); // สคริปต์ลาวในลิงก์ไทย
    expect((await take(u, def.token, TH_SCRIPT[0].id)).status).toBe(422); // สคริปต์ไทยในลิงก์ลาว
    const r = await take(u, th.token, TH_SCRIPT[0].id);
    expect(r.status).toBe(200);
  });
});
