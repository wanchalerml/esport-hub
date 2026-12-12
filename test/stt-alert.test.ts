/**
 * #stt-correct-alert (superapp-101): สัปดาห์ที่จบแล้ว อัตราแก้ > 30% (ตัวอย่าง ≥ 50) → push แอดมิน + issue ครั้งเดียว
 * ประเมินโมเดลฟรี (แอดมินกด) → CER ต่อโมเดล · ไม่สลับโมเดลเอง · ไม่ส่งเนื้อความ/ตัวตนออก
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as A from "../src/server/services/stt-alert";
import { weekOf } from "../src/server/services/stt-stats";
import { STT_MODEL_TURBO } from "../src/server/translate/stt";
import { utcDay } from "../src/server/usage";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const WEEK = 7 * 86_400_000;
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json" };
}
const call = async (uid: string, path: string, method: string, body?: unknown) =>
  SELF.fetch(`${ORIGIN}${path}`, { method, headers: await headers(uid), body: body === undefined ? undefined : JSON.stringify(body) });
const seed = (week: string, lang: string, transcribed: number, corrected: number) =>
  env.DB.prepare("INSERT OR REPLACE INTO stt_weekly (week, lang, voice_n, transcribed_n, corrected_n, hyp_chars, fix_hyp_chars, fix_ref_chars, edit_chars) VALUES (?, ?, ?, ?, ?, 1000, 100, 110, 30)")
    .bind(week, lang, transcribed, transcribed, corrected)
    .run();

function fakeFetch() {
  const calls: { url: string; body: string }[] = [];
  const f = (async (u: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(u), body: String(init?.body ?? "") });
    return new Response(JSON.stringify({ number: 77 }), { status: 201 });
  }) as typeof fetch;
  return { f, calls };
}

describe("แจ้งเตือนอัตราแก้คำถอดเสียง", () => {
  it("> 30% และตัวอย่าง ≥ 50 = แจ้งครั้งเดียว (issue ตัวเลขอย่างเดียว) · ไม่ถึงเกณฑ์/ตัวอย่างน้อย/สัปดาห์นี้ = ไม่แจ้ง", async () => {
    const now = Date.now();
    const last = weekOf(now - WEEK);
    await seed(last, "lo", 60, 25); // 41.7% → แจ้ง
    await seed(last, "th", 100, 30); // 30% พอดี → ไม่แจ้ง
    await seed(last, "vi", 40, 30); // ตัวอย่างน้อย → ไม่แจ้ง
    await seed(weekOf(now), "ko", 80, 60); // สัปดาห์ยังไม่จบ → ไม่แจ้ง
    const { f, calls } = fakeFetch();
    const ctx = makeCtx({ ...env, GITHUB_ALERT_TOKEN: "test-token-not-secret" } as unknown as Env, null);
    expect(await A.checkSttAlerts(ctx, f)).toEqual(["lo"]);
    const issue = calls.find((c) => c.url.endsWith("/issues"))!;
    expect(issue).toBeDefined();
    const body = JSON.parse(issue.body) as { title: string; labels: string[]; body: string };
    expect(body.labels).toEqual(["stt-alert"]);
    expect(body.title).toContain("lo");
    expect(body.body).toContain("41.7%");
    expect(body.body).not.toMatch(/@|user_id/);
    expect(await A.checkSttAlerts(ctx, f)).toEqual([]); // ครั้งเดียวต่อ (สัปดาห์, ภาษา)
    const row = await env.DB.prepare("SELECT issue_number, sample FROM stt_alerts WHERE week = ? AND lang = 'lo'").bind(last).first<{ issue_number: number; sample: number }>();
    expect(row).toMatchObject({ issue_number: 77, sample: 60 });
  });

  it("แอดมินเห็นในหน้าอัตรา · ประเมินโมเดลฟรีได้ CER ต่อโมเดล · ไม่เปลี่ยนโมเดลที่ใช้ถอดจริง · คนอื่น 403", async () => {
    await env.DB.prepare("DELETE FROM ai_usage_daily WHERE day = ?").bind(utcDay()).run();
    const admin = await mkUser({ admin: true });
    const user = await mkUser();
    const week = weekOf(Date.now() - WEEK);
    await env.DB.prepare("INSERT OR IGNORE INTO stt_alerts (week, lang, rate, sample, created_at) VALUES (?, 'en', 40, 60, ?)").bind(week, Date.now()).run();
    // คู่ที่ตรวจแล้ว (ตัวจำลองถอดได้ "[stt:<id>] <bytes>")
    const key = `stt/${crypto.randomUUID()}`;
    await env.VOICE_REC!.put(key, new Uint8Array(10));
    await env.DB.prepare(
      "INSERT INTO stt_pairs (id, user_id, src_hash, lang, r2_key, mime, bytes, dur_ms, orig, fixed, consent_version, review, created_at, updated_at, delete_after) VALUES (?, ?, ?, 'en', ?, 'audio/ogg', 10, 2000, 'x', '[stt:turbo] 10', 'v', 'approved', 0, ?, ?)",
    ).bind(crypto.randomUUID(), user, crypto.randomUUID(), key, Date.now(), Date.now() + WEEK).run();
    const rate = (await (await call(admin, "/api/admin/stt-rate", "GET")).json()) as { alerts: { lang: string; week: string }[] };
    expect(rate.alerts.find((a) => a.lang === "en" && a.week === week)).toBeDefined();
    expect((await call(user, "/api/admin/stt-alerts/eval", "POST", { week, lang: "en" })).status).toBe(403);
    expect((await call(admin, "/api/admin/stt-alerts/eval", "POST", { week, lang: "xx" })).status).toBe(404);
    const r = (await (await call(admin, "/api/admin/stt-alerts/eval", "POST", { week, lang: "en" })).json()) as A.EvalResult;
    expect(r.clips).toBeGreaterThanOrEqual(1);
    expect(r.models.map((m) => m.id)).toEqual(["turbo-vocab", "turbo", "whisper"]);
    expect(r.models.find((m) => m.id === "turbo")!.cer).toBeLessThan(r.models.find((m) => m.id === "whisper")!.cer!);
    const after = (await (await call(admin, "/api/admin/stt-rate", "GET")).json()) as { alerts: { lang: string; eval: A.EvalResult | null }[] };
    expect(after.alerts.find((a) => a.lang === "en")!.eval).toMatchObject({ clips: r.clips });
    expect(STT_MODEL_TURBO).toBe("@cf/openai/whisper-large-v3-turbo"); // ตัวที่ถอดจริงไม่เปลี่ยน
    expect((await env.DB.prepare("SELECT stt_neurons FROM ai_usage_daily WHERE day = ?").bind(utcDay()).first<{ stt_neurons: number }>())!.stt_neurons).toBeGreaterThan(0); // นับโควตา
  });
});
