/** #esport-age: อายุขั้นต่ำ · ไทย 13–19 ต้องผู้ปกครองยินยอม · ถอนยินยอม · หมดเวลา 14 วัน · โซนอื่น teen-by-default */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CURRENT_CONSENT_VERSION } from "../src/consent/texts";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import { startDm } from "../src/server/services/dm";
import { CONSENT_WINDOW_MS, purgeExpiredConsents, requestParentConsent } from "../src/server/services/consent";
import { completeOnboarding, getMyProfile, getPublicProfile, updateMyProfile } from "../src/server/services/profiles";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });

async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;

/** วัยรุ่นไทยที่รอผู้ปกครอง + ลิงก์ที่ส่งถึงผู้ปกครอง */
async function pendingThaiTeen(age = 15) {
  const u = await mkUser({ birth: birthForAge(age), zone: "th" });
  const { devLink } = await requestParentConsent(ctxOf(u), `parent-${u.slice(0, 8)}@x.test`, ORIGIN);
  return { u, token: tokenOf(devLink!) };
}

async function decide(token: string, decision: "grant" | "deny", version = CURRENT_CONSENT_VERSION) {
  return SELF.fetch(`${ORIGIN}/api/consent/parent`, {
    method: "POST",
    headers: { Origin: ORIGIN },
    body: JSON.stringify({ token, decision, version, locale: "th" }),
  });
}

describe("อายุขั้นต่ำ 13 ทุกโซน", () => {
  it.each(["th", "vn", "global"])("โซน %s อายุ 12 สมัครไม่ได้", async (zone) => {
    const u = await mkUser({ onboard: false });
    await expect(completeOnboarding(ctxOf(u), { birth_date: birthForAge(12), country_zone: zone, username: `kid_${zone}` })).rejects.toEqual(
      code("under_minimum_age"),
    );
  });
});

describe("โซนไทย 13–19: ก่อนยินยอม", () => {
  it("อายุ 13 / 19 → รอยินยอม · อายุ 20 → ไม่ต้อง", async () => {
    expect((await getMyProfile(ctxOf(await mkUser({ birth: birthForAge(13) })))).account_status).toBe("pending_consent");
    expect((await getMyProfile(ctxOf(await mkUser({ birth: birthForAge(19) })))).account_status).toBe("pending_consent");
    expect((await getMyProfile(ctxOf(await mkUser({ birth: birthForAge(20) })))).account_status).toBe("active");
  });

  it("ระหว่างรอ: ห้ามแชท/DM/สร้าง-เข้าเซิร์ฟเวอร์/อัปโหลด/โปรไฟล์สาธารณะ · ใช้ได้แค่หน้ารอยืนยัน", async () => {
    const adult = await mkUser();
    const server = await S.createServer(ctxOf(adult), { name: "open", country_zone: "th", is_discoverable: true });
    const channel = (await S.listChannels(ctxOf(adult), server))[0].id;
    const { u } = await pendingThaiTeen();
    await expect(S.createServer(ctxOf(u), { name: "x1", country_zone: "th" })).rejects.toEqual(code("parental_consent_required"));
    await expect(S.joinDiscoverableServer(ctxOf(u), server)).rejects.toEqual(code("parental_consent_required"));
    await expect(startDm(ctxOf(u), adult)).rejects.toEqual(code("parental_consent_required"));
    await expect(getPublicProfile(ctxOf(adult), u)).rejects.toEqual(code("not_found"));
    const h = await headers(u);
    const gated = await SELF.fetch(`${ORIGIN}/api/servers`, { headers: h });
    expect(gated.status).toBe(403);
    expect(await gated.json()).toEqual({ error: "parental_consent_required" });
    expect((await SELF.fetch(`${ORIGIN}/api/upload?room=channel:${channel}`, { method: "POST", headers: { ...h, "Content-Type": "image/png" }, body: "x" })).status).toBe(403);
    expect((await SELF.fetch(`${ORIGIN}/api/me`, { method: "PATCH", headers: h, body: JSON.stringify({ display_name: "x" }) })).status).toBe(403);
    expect((await SELF.fetch(`${ORIGIN}/api/rt/channel:${channel}`, { headers: { ...h, Upgrade: "websocket" } })).status).toBe(403);
    // หน้ารอยืนยันใช้ได้
    expect((await SELF.fetch(`${ORIGIN}/api/me`, { headers: h })).status).toBe(200);
    const st = (await (await SELF.fetch(`${ORIGIN}/api/consent`, { headers: h })).json()) as { status: string; parent_email: string };
    expect(st.status).toBe("pending");
    expect(st.parent_email).toMatch(/^p\*\*\*@x\.test$/);
  });

  it("อีเมลผู้ปกครองซ้ำกับอีเมลตัวเองไม่ได้ · ส่งถี่เกินไม่ได้", async () => {
    const u = await mkUser({ birth: birthForAge(16) });
    await expect(requestParentConsent(ctxOf(u), `${u}@x.test`, ORIGIN)).rejects.toEqual(code("parent_email_same_as_child"));
    await requestParentConsent(ctxOf(u), "mom@x.test", ORIGIN);
    await expect(requestParentConsent(ctxOf(u), "mom@x.test", ORIGIN)).rejects.toEqual(code("rate_limited"));
  });

  it("ย้ายโซนออกจากไทยไม่ทำให้พ้นการยืนยัน · ย้ายเข้าไทยตอนอายุ < 20 ต้องยืนยัน", async () => {
    const th = await mkUser({ birth: birthForAge(16) });
    await expect(updateMyProfile(ctxOf(th), { country_zone: "vn" })).resolves.toBeTruthy();
    expect((await getMyProfile(ctxOf(th))).account_status).toBe("pending_consent");
    const vn = await mkUser({ birth: birthForAge(16), zone: "vn" });
    expect((await getMyProfile(ctxOf(vn))).account_status).toBe("active");
    await updateMyProfile(ctxOf(vn), { country_zone: "th" });
    expect((await getMyProfile(ctxOf(vn))).account_status).toBe("pending_consent");
  });
});

describe("ผู้ปกครองยินยอม", () => {
  it("หน้าผู้ปกครองเห็นข้อความร่าง + เวอร์ชัน · ยินยอมแล้วเก็บเวลา/อีเมล/เวอร์ชัน · วัยรุ่นใช้งานได้", async () => {
    const { u, token } = await pendingThaiTeen(17);
    const info = (await (await SELF.fetch(`${ORIGIN}/api/consent/parent?token=${encodeURIComponent(token)}`)).json()) as {
      consent: { version: string; draft: boolean };
    };
    expect(info.consent.version).toBe(CURRENT_CONSENT_VERSION);
    expect(info.consent.draft).toBe(true);
    const r = await decide(token, "grant");
    expect(r.status).toBe(200);
    expect(((await r.json()) as { devWithdrawLink: string }).devWithdrawLink).toContain("/consent/withdraw?token=");
    const row = await env.DB.prepare("SELECT status, parent_email, consent_version, consent_locale, granted_at FROM parental_consents WHERE user_id = ?")
      .bind(u)
      .first<{ status: string; parent_email: string; consent_version: string; consent_locale: string; granted_at: number }>();
    expect(row).toMatchObject({ status: "granted", parent_email: `parent-${u.slice(0, 8)}@x.test`, consent_version: CURRENT_CONSENT_VERSION, consent_locale: "th" });
    expect(row!.granted_at).toBeGreaterThan(0);
    const me = await getMyProfile(ctxOf(u));
    expect(me.account_status).toBe("active");
    expect(me.age_group).toBe("teen");
    expect(me.allow_stranger_dm).toBe(false);
    expect(await S.createServer(ctxOf(u), { name: "teen server", country_zone: "th" })).toBeTruthy();
  });

  it("ลิงก์ใช้ซ้ำไม่ได้ · เวอร์ชันข้อความไม่ตรงถูกปฏิเสธ · token ปลอมไม่ได้", async () => {
    const { token } = await pendingThaiTeen();
    expect((await decide(token, "grant", "old-version")).status).toBe(422);
    expect((await decide(token, "grant")).status).toBe(200);
    expect((await decide(token, "grant")).status).toBe(404);
    expect((await decide("forged", "grant")).status).toBe(404);
  });

  it("ผู้ปกครองไม่ยินยอม → ลบบัญชีและข้อมูลทันที", async () => {
    const { u, token } = await pendingThaiTeen();
    expect(await (await decide(token, "deny")).json()).toEqual({ status: "deleted" });
    expect(await env.DB.prepare("SELECT 1 AS x FROM users WHERE id = ?").bind(u).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 AS x FROM parental_consents WHERE user_id = ?").bind(u).first()).toBeNull();
  });
});

describe("ถอนความยินยอม", () => {
  it("ถอนจากลิงก์ → ระงับทันที: session ถูกลบ · WebSocket ถูกตัด · ใช้ฟีเจอร์ไม่ได้", async () => {
    const adult = await mkUser();
    const server = await S.createServer(ctxOf(adult), { name: "withdraw", country_zone: "th", is_discoverable: true });
    const room = `channel:${(await S.listChannels(ctxOf(adult), server))[0].id}`;
    const { u, token } = await pendingThaiTeen();
    const { devWithdrawLink } = (await (await decide(token, "grant")).json()) as { devWithdrawLink: string };
    await S.joinDiscoverableServer(ctxOf(u), server);
    const h = await headers(u);
    const res = await SELF.fetch(`${ORIGIN}/api/rt/${room}`, { headers: { ...h, Upgrade: "websocket" } });
    expect(res.status).toBe(101);
    const ws = res.webSocket!;
    let closed: number | null = null;
    ws.addEventListener("close", (e) => (closed = e.code));
    ws.accept();

    const w = await SELF.fetch(`${ORIGIN}/api/consent/withdraw`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ token: tokenOf(devWithdrawLink) }) });
    expect(w.status).toBe(200);
    for (let i = 0; i < 100 && closed === null; i++) await new Promise((r) => setTimeout(r, 10));
    expect(closed).toBe(4003);
    expect((await SELF.fetch(`${ORIGIN}/api/servers`, { headers: h })).status).toBe(401);
    expect((await getMyProfile(ctxOf(u))).account_status).toBe("suspended");
    await expect(S.createServer(ctxOf(u), { name: "x1", country_zone: "th" })).rejects.toEqual(code("account_suspended"));
    const h2 = await headers(u);
    expect(await (await SELF.fetch(`${ORIGIN}/api/servers`, { headers: h2 })).json()).toEqual({ error: "account_suspended" });
    expect((await S.listMembers(ctxOf(adult), server)).some((m) => m.user_id === u)).toBe(false);
    // ถอนซ้ำได้ (idempotent)
    expect((await SELF.fetch(`${ORIGIN}/api/consent/withdraw`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ token: tokenOf(devWithdrawLink) }) })).status).toBe(200);
  });
});

describe("หมดเวลา 14 วัน", () => {
  it("ไม่ยินยอมภายใน 14 วัน → cron ลบบัญชีและข้อมูล · ยังไม่ครบ/ยินยอมแล้วไม่ถูกลบ", async () => {
    const waiting = await mkUser({ birth: birthForAge(15) });
    const { u: granted, token } = await pendingThaiTeen();
    await decide(token, "grant");
    const s = await createSession(ctxOf(waiting), waiting);

    const at13d = makeCtx(env, null);
    at13d.now = () => Date.now() + CONSENT_WINDOW_MS - 24 * 3600_000;
    await purgeExpiredConsents(at13d);
    expect(await env.DB.prepare("SELECT 1 AS x FROM users WHERE id = ?").bind(waiting).first()).not.toBeNull();

    const at15d = makeCtx(env, null);
    at15d.now = () => Date.now() + CONSENT_WINDOW_MS + 24 * 3600_000;
    expect(await purgeExpiredConsents(at15d)).toBeGreaterThanOrEqual(1);
    for (const t of ["users", "profiles"]) {
      expect(await env.DB.prepare(`SELECT 1 AS x FROM ${t} WHERE id = ?`).bind(waiting).first()).toBeNull();
    }
    for (const t of ["sessions", "parental_consents"]) {
      expect(await env.DB.prepare(`SELECT 1 AS x FROM ${t} WHERE user_id = ?`).bind(waiting).first()).toBeNull();
    }
    expect((await SELF.fetch(`${ORIGIN}/api/me`, { headers: { Cookie: `__Host-eh_sid=${s.token}` } })).status).toBe(401);
    expect(await env.DB.prepare("SELECT 1 AS x FROM users WHERE id = ?").bind(granted).first()).not.toBeNull();
  });

  it("ส่งลิงก์หลังครบกำหนดไม่ได้", async () => {
    const u = await mkUser({ birth: birthForAge(14) });
    const late = makeCtx(env, u);
    late.now = () => Date.now() + CONSENT_WINDOW_MS + 1000;
    await expect(requestParentConsent(late, "dad@x.test", ORIGIN)).rejects.toEqual(code("consent_expired"));
  });
});

describe("โซนอื่น 13–17 = teen-by-default (ไม่ต้องยินยอม)", () => {
  it.each(["vn", "jp", "global"])("โซน %s อายุ 15: ใช้งานได้ · teen · ปิด DM คนแปลกหน้า", async (zone) => {
    const u = await mkUser({ birth: birthForAge(15), zone });
    await updateMyProfile(ctxOf(u), { allow_stranger_dm: true });
    const me = await getMyProfile(ctxOf(u));
    expect(me.account_status).toBe("active");
    expect(me.parental_consent).toBe("not_required");
    expect(me.age_group).toBe("teen");
    expect(me.allow_stranger_dm).toBe(false);
  });
  it("โซนอื่นอายุ 18–19 = adult (ไม่ติดกติกาไทย)", async () => {
    const me = await getMyProfile(ctxOf(await mkUser({ birth: birthForAge(18), zone: "vn" })));
    expect(me).toMatchObject({ account_status: "active", age_group: "adult" });
  });
});
