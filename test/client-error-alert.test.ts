/** #error-alert: รหัสเดียวกัน > 5 ครั้ง/10 นาที → GitHub issue (1/รหัส/วัน · ซ้ำ = คอมเมนต์ไม่ถี่กว่าชั่วโมงละครั้ง) + push แอดมิน */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Ctx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { ALERT_LABEL, ALERT_MAX_ISSUES_PER_DAY, maybeAlert } from "../src/server/services/client-error-alert";
import { recordClientEvent, userHash } from "../src/server/services/client-errors";
import { mkUser } from "./helpers";

type Call = { url: string; body: Record<string, unknown> };
function fakeFetch(calls: Call[]) {
  let n = 100;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
    if (url.includes("api.github.com")) return new Response(JSON.stringify({ number: ++n }), { status: 201 });
    return new Response(null, { status: 201 });
  }) as typeof fetch;
}
const ctxAt = (e: Env, at: () => number): Ctx => ({ env: e, db: e.DB, userId: null, now: at, ip: null });
async function events(code: string, n: number, at: number, area = "voice") {
  const hash = await userHash(await mkUser());
  for (let i = 0; i < n; i++)
    await env.DB.prepare("INSERT INTO client_errors (at, day, area, code, browser, os, device, mime, user_hash) VALUES (?, ?, ?, ?, 'Chrome 131', 'Android 14', 'android', 'audio/mp4', ?)")
      .bind(at - i * 1000, new Date(at).toISOString().slice(0, 10), area, code, hash)
      .run();
  return hash;
}
const withToken = { ...env, GITHUB_ALERT_TOKEN: "test-token-not-real" } as Env;

describe("#error-alert", () => {
  it("5 ครั้ง = ไม่แจ้ง · ครั้งที่ 6 = เปิด issue ป้าย client-error-alert (ไม่มี user hash/ตัวตนใน issue)", async () => {
    const now = Date.now();
    const calls: Call[] = [];
    const hash = await events("alert_a", 5, now);
    expect(await maybeAlert(ctxAt(withToken, () => now), "voice", "alert_a", fakeFetch(calls))).toBe("none");
    await events("alert_a", 1, now);
    expect(await maybeAlert(ctxAt(withToken, () => now), "voice", "alert_a", fakeFetch(calls))).toBe("opened");
    const issue = calls.find((c) => c.url.endsWith("/repos/wanchalerml/esport-hub/issues"))!;
    expect(issue.body.labels).toEqual([ALERT_LABEL]);
    expect(String(issue.body.title)).toContain("voice · alert_a");
    expect(String(issue.body.body)).toContain("Chrome 131");
    expect(JSON.stringify(issue.body)).not.toContain(hash);
    const row = await env.DB.prepare("SELECT issue_number FROM client_error_alerts WHERE code = 'alert_a'").first<{ issue_number: number }>();
    expect(row?.issue_number).toBeGreaterThan(100);
  });

  it("วันเดียวกัน: ใน 1 ชม. ไม่แจ้งซ้ำ · เกิน 1 ชม. = คอมเมนต์ใน issue เดิม (ไม่เปิดใหม่)", async () => {
    let now = Date.now();
    const calls: Call[] = [];
    await events("alert_b", 6, now);
    expect(await maybeAlert(ctxAt(withToken, () => now), "voice", "alert_b", fakeFetch(calls))).toBe("opened");
    await events("alert_b", 1, now);
    expect(await maybeAlert(ctxAt(withToken, () => now), "voice", "alert_b", fakeFetch(calls))).toBe("none");
    now += 3600_000 + 1000;
    await events("alert_b", 6, now);
    expect(await maybeAlert(ctxAt(withToken, () => now), "voice", "alert_b", fakeFetch(calls))).toBe("commented");
    expect(calls.filter((c) => c.url.endsWith("/issues"))).toHaveLength(1);
    expect(calls.filter((c) => /\/issues\/\d+\/comments$/.test(c.url))).toHaveLength(1);
  });

  it("ไม่มี token = ไม่เรียก GitHub (แจ้งแค่ push) · ยังจำว่าแจ้งแล้ว", async () => {
    const now = Date.now();
    const calls: Call[] = [];
    await events("alert_c", 6, now);
    expect(await maybeAlert(ctxAt({ ...env, GITHUB_ALERT_TOKEN: undefined } as Env, () => now), "voice", "alert_c", fakeFetch(calls))).toBe("opened");
    expect(calls.some((c) => c.url.includes("api.github.com"))).toBe(false);
    const row = await env.DB.prepare("SELECT issue_number FROM client_error_alerts WHERE code = 'alert_c'").first<{ issue_number: number | null }>();
    expect(row).toEqual({ issue_number: null });
  });

  it(`เปิด issue ใหม่ได้ไม่เกิน ${ALERT_MAX_ISSUES_PER_DAY} รหัส/วัน`, async () => {
    const now = Date.now();
    const calls: Call[] = [];
    for (let i = 0; i < ALERT_MAX_ISSUES_PER_DAY + 2; i++) {
      await events(`flood_${i}`, 6, now, "js");
      await maybeAlert(ctxAt(withToken, () => now), "js", `flood_${i}`, fakeFetch(calls));
    }
    const day = new Date(now).toISOString().slice(0, 10);
    const opened = await env.DB.prepare("SELECT count(*) AS n FROM client_error_alerts WHERE day = ? AND issue_number IS NOT NULL").bind(day).first<{ n: number }>();
    expect(opened?.n).toBe(ALERT_MAX_ISSUES_PER_DAY);
  });
});

it("#call-no-sound: รหัส info: บันทึกแต่ไม่เข้าตัวเตือน", async () => {
  const uid = await mkUser();
  const ctx: Ctx = { ...ctxAt(env, () => Date.now()), userId: uid };
  for (let i = 0; i < 7; i++) for (const code of ["info:peer_quiet:ear", "mic_ended"]) await recordClientEvent(ctx, { area: "call", code }, "Android 14 Chrome/131");
  const n = await env.DB.prepare("SELECT count(*) AS n FROM client_errors WHERE code = 'info:peer_quiet:ear'").first<{ n: number }>();
  expect(n?.n).toBe(7);
  const al = await env.DB.prepare("SELECT code FROM client_error_alerts WHERE area = 'call'").all<{ code: string }>();
  expect(al.results.map((r) => r.code)).toEqual(["mic_ended"]);
});
