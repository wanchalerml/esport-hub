/** #client-error-log: รับ error จากเครื่อง → client_errors (ไม่มีเนื้อหา/ตัวตน) · เพดานต่อชั่วโมง · ลบ 30 วัน · แอดมินดูยอดรายวัน */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { makeCtx } from "../src/server/ctx";
import { errorSummary } from "../src/server/services/safety-admin";
import { browserOf, cleanupClientErrors, clientErrorDaily, CLIENT_ERROR_PER_HOUR, osOf, sanitizePage, userHash } from "../src/server/services/client-errors";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

async function headers(uid: string, ua = ANDROID) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "Content-Type": "application/json", "User-Agent": ua };
}
const post = (h: Record<string, string>, b: unknown) => SELF.fetch(`${ORIGIN}/api/client-errors`, { method: "POST", headers: h, body: JSON.stringify(b) });
type Row = Record<string, unknown>;
const rowsOf = async (uid: string) => (await env.DB.prepare("SELECT * FROM client_errors WHERE user_hash = ? ORDER BY id").bind(await userHash(uid)).all<Row>()).results;

describe("ตัวช่วยตัดข้อมูลระบุตัว", () => {
  it("หน้า: ตัด query/hash/basePath · รหัสห้อง/uuid → :room/:id", () => {
    expect(sanitizePage("/chat/c/dm%3A6f1c2e0a-1b2c-4d5e-8f90-123456789abc?x=1#y")).toBe("/c/:room");
    expect(sanitizePage("https://app.aaiixz.com/chat/u/6f1c2e0a-1b2c-4d5e-8f90-123456789abc")).toBe("/u/:id");
    expect(sanitizePage("/chat/friends/add?token=secret123")).toBe("/friends/add");
    expect(sanitizePage("/chat")).toBe("/");
    expect(sanitizePage(42)).toBeNull();
  });
  it("เบราว์เซอร์/OS = ตระกูล + รุ่นหลัก (ไม่เก็บ UA เต็ม)", () => {
    expect(browserOf(ANDROID)).toBe("Chrome 131");
    expect(osOf(ANDROID)).toBe("Android 14");
    expect(browserOf(IPHONE)).toBe("Safari 18");
    expect(osOf(IPHONE)).toBe("iOS 18");
    expect(browserOf(null)).toBe("unknown");
  });
});

describe("POST /api/client-errors", () => {
  it("เก็บแค่ฟิลด์ที่กำหนด · ไม่มี user id ตรง/UA เต็ม/ข้อความอิสระ · ไม่ล็อกอิน = 401", async () => {
    const uid = await mkUser();
    const h = await headers(uid);
    const r = await post(h, {
      area: "voice",
      code: "file_type_not_allowed",
      page: "/chat/c/dm%3Aabc-secret-room-123456?q=hello",
      app_version: "abc1234",
      mime: "audio/mp4;codecs=mp4a.40.2",
      size: 48213,
      status: 415,
      src: "https://arena.aaiixz.com/chat/_next/static/chunks/app/c/page-1a2b3c.js?v=1:12:345",
      // ฟิลด์ที่ห้ามเก็บ — ต้องถูกทิ้ง
      message: "ข้อความลับ 0812345678",
      token: "tok_secret",
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, kept: true });
    const rows = await rowsOf(uid);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toMatchObject({ area: "voice", code: "file_type_not_allowed", page: "/c/:room", app_version: "abc1234", browser: "Chrome 131", os: "Android 14", device: "android", mime: "audio/mp4", size: 48213, status: 415, src: "page-1a2b3c.js:12:345" });
    const all = JSON.stringify(row);
    for (const bad of [uid, "0812345678", "tok_secret", "secret-room", "hello", "Pixel 8", "Mozilla"]) expect(all).not.toContain(bad);
    expect(Object.keys(row).sort()).toEqual(["app_version", "area", "at", "browser", "code", "day", "device", "id", "mime", "os", "page", "size", "src", "status", "user_hash"]);
    // ไม่ล็อกอิน
    expect((await post({ "Content-Type": "application/json", Origin: ORIGIN }, { area: "js", code: "js:typeerror" })).status).toBe(401);
  });

  it("ตรวจรูปแบบ: กลุ่มนอกชุด / รหัสมีช่องว่างหรือยาวเกิน = 422 · MIME/ขนาด/เวอร์ชันผิด = ไม่เก็บค่านั้น", async () => {
    const uid = await mkUser();
    const h = await headers(uid, IPHONE);
    expect((await post(h, { area: "hack", code: "x" })).status).toBe(422);
    expect((await post(h, { area: "js", code: "rm -rf /" })).status).toBe(422);
    expect((await post(h, { area: "js", code: "a".repeat(81) })).status).toBe(422);
    expect((await post(h, { area: "file", code: "upload_failed", mime: "<script>", size: -5, app_version: "x y", status: 9999 })).status).toBe(200);
    const [row] = await rowsOf(uid);
    expect(row).toMatchObject({ area: "file", mime: null, size: null, app_version: null, status: null, browser: "Safari 18", os: "iOS 18", device: "ios" });
  });

  it(`เพดาน ${CLIENT_ERROR_PER_HOUR} ครั้ง/ชั่วโมงต่อผู้ใช้ → เกินแล้วทิ้ง (ยังตอบ 200 ไม่ให้เครื่องส่งซ้ำ)`, async () => {
    const uid = await mkUser();
    const h = await headers(uid);
    for (let i = 0; i < CLIENT_ERROR_PER_HOUR; i++) expect((await post(h, { area: "js", code: `js:e${i}` })).status).toBe(200);
    const over = await post(h, { area: "js", code: "js:over" });
    expect(over.status).toBe(200);
    expect(await over.json()).toEqual({ ok: true, kept: false });
    expect(await rowsOf(uid)).toHaveLength(CLIENT_ERROR_PER_HOUR);
    // คนอื่นไม่โดนด้วย
    const other = await mkUser();
    expect(await (await post(await headers(other), { area: "js", code: "js:ok" })).json()).toEqual({ ok: true, kept: true });
  });

  it("รูปแบบเดิม {code, ext} (เล่นเสียงไม่ได้) ยังใช้ได้ → error_daily + แถว voice_play", async () => {
    const uid = await mkUser();
    const h = await headers(uid);
    expect((await post(h, { code: "media_format", ext: "m4a" })).status).toBe(200);
    expect((await post(h, { code: "nope", ext: "m4a" })).status).toBe(422);
    const [row] = await rowsOf(uid);
    expect(row).toMatchObject({ area: "voice_play", code: "media_format", mime: "audio/mp4" });
  });
});

describe("ลบ 30 วัน + หน้าแอดมิน", () => {
  it("cron ลบแถวเกิน 30 วัน · แอดมินเห็นยอดรายวันตามรหัส (คนทั่วไป = 403)", async () => {
    const uid = await mkUser();
    const hash = await userHash(uid);
    const now = Date.now();
    const ins = (at: number, code: string, browser: string, mime: string | null) =>
      env.DB.prepare("INSERT INTO client_errors (at, day, area, code, browser, os, device, mime, user_hash) VALUES (?, ?, 'voice', ?, ?, 'Android 14', 'android', ?, ?)")
        .bind(at, new Date(at).toISOString().slice(0, 10), code, browser, mime, hash)
        .run();
    await ins(now - 31 * 86400_000, "old_code", "Chrome 120", null);
    await ins(now - 1000, "zz_daily", "Chrome 131", "audio/mp4");
    await ins(now - 900, "zz_daily", "Chrome 131", "audio/mp4");
    await ins(now - 800, "zz_daily", "Safari 18", "audio/mp4");
    await cleanupClientErrors(makeCtx(env, null));
    const left = (await env.DB.prepare("SELECT code FROM client_errors WHERE user_hash = ?").bind(hash).all<{ code: string }>()).results.map((r) => r.code);
    expect(left).not.toContain("old_code");
    expect(left.filter((c) => c === "zz_daily")).toHaveLength(3);

    const admin = await mkUser({ admin: true });
    const daily = await clientErrorDaily(ctxOf(admin));
    expect(daily.find((d) => d.code === "zz_daily")).toMatchObject({ area: "voice", n: 3, users: 1, top_browser: "Chrome 131", top_mime: "audio/mp4" });
    await expect(clientErrorDaily(ctxOf(uid))).rejects.toThrow();
    const ah = await headers(admin);
    expect((await SELF.fetch(`${ORIGIN}/api/admin/client-errors`, { headers: ah })).status).toBe(200);
    expect((await SELF.fetch(`${ORIGIN}/api/admin/client-errors`, { headers: await headers(uid) })).status).toBe(403);
  });
});

describe("#call-no-sound: รหัส info: = ยอดรวมต่อวัน ไม่บอกว่าใครโทรเมื่อไหร่", () => {
  const code = "info:sound_ok:ear";
  const key = `client:call:${code}:android`;
  const daily = () => env.DB.prepare("SELECT * FROM error_daily WHERE key = ?").bind(key).all<Row>();
  it("ไม่มีแถวใน client_errors · นับรวมข้ามคน · เวลา = ต้นวัน · ไม่มีรหัสผู้ใช้ · แอดมินเห็นยอด · ไม่เข้าตัวเตือน", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    for (const uid of [a, b]) {
      const h = await headers(uid);
      for (let i = 0; i < 4; i++) expect(await (await post(h, { area: "call", code, page: "/chat/c/dm%3Ax" })).json()).toMatchObject({ kept: true });
      expect(await rowsOf(uid)).toHaveLength(0);
    }
    const rows = (await daily()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 8, last_message: "" });
    expect(Number(rows[0].last_at) % 86_400_000).toBe(0);
    for (const uid of [a, b]) for (const id of [uid, await userHash(uid)]) expect(JSON.stringify(rows)).not.toContain(id);
    const admin = await mkUser();
    await env.DB.prepare("INSERT INTO app_admins (user_id, created_at) VALUES (?, 1)").bind(admin).run();
    expect(((await errorSummary(ctxOf(admin))) as Row[]).find((r) => r.key === key)).toMatchObject({ count: 8 });
    expect((await env.DB.prepare("SELECT 1 FROM client_error_alerts WHERE code LIKE 'info:%'").all()).results).toHaveLength(0);
  });
  it("ยิงรัวเกินเพดานต่อคน = ทิ้ง · รหัสนอกชุด/กลุ่มอื่น = 422", async () => {
    const h = await headers(await mkUser());
    const kept: boolean[] = [];
    for (let i = 0; i < CLIENT_ERROR_PER_HOUR + 3; i++) kept.push(((await (await post(h, { area: "call", code: "info:mic_zero" })).json()) as { kept: boolean }).kept);
    expect(kept.filter(Boolean)).toHaveLength(CLIENT_ERROR_PER_HOUR);
    const g = await headers(await mkUser());
    for (const ok of ["info:mic_tip", "info:mic_tip_ok"]) expect(await (await post(g, { area: "call", code: ok })).json()).toMatchObject({ kept: true }); // #mic-quiet-tip
    for (const bad of [{ area: "call", code: "info:anything" }, { area: "call", code: "info:sound_ok:me" }, { area: "js", code }]) expect((await post(h, bad)).status).toBe(422);
  });
});
