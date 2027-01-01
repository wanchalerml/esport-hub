/** #link-preview-yt (issue #273 ก) */
import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { youtubeId } from "../src/lib/youtube";
import { resetSafetyCache } from "../src/server/safety/filter";
import { createSession } from "../src/server/auth/session";
import { checkClip, clipCover, clipInfo, resetYtRate, YT_RATE, ytRateOk } from "../src/server/services/link-preview";
import * as S from "../src/server/services/servers";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const code = (c: string) => expect.objectContaining({ code: c });
const rid = () => crypto.randomUUID().replaceAll("-", "").slice(0, 11);
beforeEach(() => (resetYtRate(), resetSafetyCache()));

describe("รหัสคลิปจากลิงก์", () => {
  it("รับ watch · youtu.be · shorts · live · m. · music.", () => {
    for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3s", "http://youtube.com/watch?list=x&v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://youtube.com/live/dQw4w9WgXcQ?feature=share", "https://m.youtube.com/watch?v=dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ"]) expect(youtubeId(u), u).toBe("dQw4w9WgXcQ");
  });
  it("ไม่รับโดเมนหลอก · รหัสผิดรูป · user:pass@ · พอร์ต · หน้าอื่น", () => {
    for (const u of ["https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", "https://evilyoutube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ/../x", "https://youtu.be/short", "https://youtu.be/dQw4w9WgXcQx", "https://a:b@youtu.be/dQw4w9WgXcQ", "https://youtu.be:8443/dQw4w9WgXcQ", "https://www.youtube.com/@channel", "https://www.youtube.com/watch", "javascript:alert(1)", "x"]) expect(youtubeId(u), u).toBeNull();
  });
});

describe("ดึงผ่านเซิร์ฟเวอร์", () => {
  const oembed = (body: unknown, status = 200) => {
    const urls: string[] = [];
    return { urls, f: (async (u: RequestInfo | URL) => (urls.push(String(u)), new Response(typeof body === "string" ? body : JSON.stringify(body), { status }))) as typeof fetch };
  };
  it("ส่งแค่รหัสคลิปไป oEmbed · เก็บแค่ชื่อกับช่อง · ตัวอักษรกลับทิศถูกตัด · แคชครั้งเดียว", async () => {
    const id = rid();
    const a = oembed({ title: "<b>คลิป</b>\u202Egnp", author_name: "ช่อง", html: "<iframe>", thumbnail_url: "https://x" });
    expect(await clipInfo(id, a.f)).toEqual({ title: "<b>คลิป</b> gnp", channel: "ช่อง" });
    expect(a.urls).toEqual([`https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D${id}`]);
    await clipInfo(id, a.f);
    expect(a.urls).toHaveLength(1);
  });
  it("ส่วนตัว/ถูกลบ/ล่ม/ไม่ใช่ JSON/ใหญ่เกิน = not_found · ล่มชั่วคราวไม่ถูกจำ", async () => {
    for (const [b, s] of [["Unauthorized", 401], ["Not Found", 404], ["", 500], ["<html>", 200], [{ title: "x".repeat(30_000) }, 200], [{ author_name: "a" }, 200]] as const) await expect(clipInfo(rid(), oembed(b, s).f), String(s)).rejects.toEqual(code("not_found"));
    const id = rid();
    await expect(clipInfo(id, (async () => { throw new Error("net"); }) as typeof fetch)).rejects.toEqual(code("not_found"));
    expect((await clipInfo(id, oembed({ title: "กลับมา", author_name: "c" }).f)).title).toBe("กลับมา");
  });
  it("ภาพปก: jpeg เท่านั้น · ≤ 24 ชม. · เด้งไปที่อื่นไม่ตาม", async () => {
    const jpg = (async () => new Response(new Uint8Array([255, 216]), { headers: { "Content-Type": "image/jpeg" } })) as typeof fetch;
    const r = await clipCover(rid(), jpg);
    expect([r.status, r.headers.get("Content-Type"), r.headers.get("Cache-Control"), r.headers.get("X-Content-Type-Options")]).toEqual([200, "image/jpeg", "private, max-age=86400", "nosniff"]);
    for (const bad of [new Response("<svg>", { headers: { "Content-Type": "image/svg+xml" } }), new Response(null, { status: 302, headers: { Location: "https://x" } }), new Response(new Uint8Array(500_000), { headers: { "Content-Type": "image/jpeg" } })]) expect((await clipCover(rid(), (async () => bad) as typeof fetch)).status).toBe(404);
  });
});

describe("สิทธิ์", () => {
  it("ไม่ล็อกอิน 401 · คนนอกห้อง 403 · รหัสผิด 422 · เกินอัตรา 429 · YouTube อยู่ในรายการดำ = ไม่มีการ์ด", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const id = await S.createServer(ctxOf(a), { name: "yt", country_zone: "TH" });
    const ch = (await env.DB.prepare("SELECT id FROM channels WHERE server_id = ? LIMIT 1").bind(id).first<{ id: string }>())!.id;
    const room = `channel:${ch}`;
    const clip = rid();
    expect((await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/yt/${clip}`)).status).toBe(401);
    const s = await createSession(ctxOf(b), b);
    for (const tail of ["", "/cover"]) expect((await SELF.fetch(`${ORIGIN}/api/rooms/${encodeURIComponent(room)}/yt/${clip}${tail}`, { headers: { Cookie: `__Host-eh_sid=${s.token}` } })).status).toBe(403);
    expect(await checkClip(ctxOf(a), room, clip)).toBe(clip);
    await expect(checkClip(ctxOf(a), room, "../../x")).rejects.toEqual(code("invalid_clip"));
    await env.DB.prepare("INSERT INTO blocked_domains (domain, created_at) VALUES ('youtube.com', 1)").run();
    resetSafetyCache();
    await expect(checkClip(ctxOf(a), room, clip)).rejects.toEqual(code("not_found"));
    await env.DB.prepare("DELETE FROM blocked_domains WHERE domain = 'youtube.com'").run();
    resetYtRate();
    for (let i = 0; i < YT_RATE; i++) ytRateOk(a);
    await expect(checkClip(ctxOf(a), room, clip)).rejects.toEqual(code("rate_limited"));
    expect(ytRateOk(b)).toBe(true);
    expect(ytRateOk(a, Date.now() + 60_001)).toBe(true);
  });
});
