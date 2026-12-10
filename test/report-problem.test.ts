/** #report-problem: แจ้งปัญหา + รูปหน้าจอ ≤ 3 (ตรวจเนื้อไฟล์) + แนบเวอร์ชัน/เบราว์เซอร์/OS/error ล่าสุด 5 ตัว · รูปแอดมินเท่านั้น · R2 private REPORTS (#91-r2) · ลบ 30 วัน · เพดานรูปต่อคนต่อวัน */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import type { Ctx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import { userHash } from "../src/server/services/client-errors";
import { cleanupReportImages, REPORT_DAILY_BYTES, REPORT_DAILY_IMAGES, REPORT_KEEP_DAYS, reportImage, sniffImage, submitReport } from "../src/server/services/report-problem";
import { ctxOf, mkUser } from "./helpers";

const ORIGIN = "https://example.com";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

async function auth(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN, "User-Agent": ANDROID };
}
function form(message: string, images: Uint8Array[], type = "image/png") {
  const f = new FormData();
  f.set("message", message);
  f.set("page", "/chat/c/dm%3A6f1c2e0a-1b2c-4d5e-8f90-123456789abc?x=1");
  f.set("app_version", "build-123");
  images.forEach((b, i) => f.append("images", new File([b], `s${i}.png`, { type })));
  return f;
}
const send = async (uid: string, f: FormData) => SELF.fetch(`${ORIGIN}/api/report-problem`, { method: "POST", headers: await auth(uid), body: f });

describe("ตรวจชนิดรูปจากเนื้อไฟล์", () => {
  it("PNG/JPEG/WebP ผ่าน · SVG/ข้อความ/ไฟล์สั้น ไม่ผ่าน", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(SVG)).toBeNull();
    expect(sniffImage(new Uint8Array([0x89, 0x50]))).toBeNull();
  });
});

describe("POST /api/report-problem", () => {
  it("เก็บข้อความ + รูป 2 รูป + เวอร์ชัน/เบราว์เซอร์/OS (ไม่เก็บ UA เต็ม) + error ล่าสุด 5 ตัวของผู้แจ้งเท่านั้น", async () => {
    const uid = await mkUser();
    const other = await mkUser();
    const now = Date.now();
    const h = await userHash(uid);
    for (let i = 0; i < 7; i++)
      await env.DB.prepare("INSERT INTO client_errors (at, day, area, code, page, user_hash) VALUES (?, '2026-12-10', 'voice', ?, '/c/:room', ?)").bind(now - i * 1000, `code_${i}`, h).run();
    await env.DB.prepare("INSERT INTO client_errors (at, day, area, code, user_hash) VALUES (?, '2026-12-10', 'file', 'not_mine', ?)").bind(now, await userHash(other)).run();

    const res = await send(uid, form("ส่งข้อความเสียงไม่ได้", [PNG, WEBP]));
    expect(res.status).toBe(201);
    const { id, images } = (await res.json()) as { id: string; images: number };
    expect(images).toBe(2);
    const row = await env.DB.prepare("SELECT * FROM feedback WHERE id = ?").bind(id).first<Record<string, string | null>>();
    expect(row).toMatchObject({ user_id: uid, kind: "bug", page: "/c/:room", app_version: "build-123", browser: "Chrome 131", os: "Android 14", user_agent: null });
    const recent = JSON.parse(row!.recent_errors!) as { code: string }[];
    expect(recent.map((r) => r.code)).toEqual(["code_0", "code_1", "code_2", "code_3", "code_4"]);
    const imgs = (await env.DB.prepare("SELECT n, mime, size, r2_key FROM feedback_images WHERE feedback_id = ? ORDER BY n").bind(id).all()).results;
    expect(imgs).toEqual([
      { n: 1, mime: "image/png", size: PNG.byteLength, r2_key: `report/${id}/1` },
      { n: 2, mime: "image/webp", size: WEBP.byteLength, r2_key: `report/${id}/2` },
    ]);

    // รูป: แอดมินเท่านั้น
    const admin = await mkUser({ admin: true });
    const url = `${ORIGIN}/api/admin/feedback/${id}/images/2`;
    expect((await SELF.fetch(url, { headers: await auth(uid) })).status).toBe(403);
    expect((await SELF.fetch(url)).status).toBe(401);
    const ok = await SELF.fetch(url, { headers: await auth(admin) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/webp");
    expect(ok.headers.get("Cache-Control")).toContain("no-store");
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(WEBP);
  });

  it("> 3 รูป / SVG / รูปใหญ่เกิน / ข้อความสั้น = ปฏิเสธ · ไม่ล็อกอิน = 401", async () => {
    const uid = await mkUser();
    expect((await send(uid, form("hello", [PNG, PNG, PNG, PNG]))).status).toBe(422);
    expect((await send(uid, form("hello", [SVG], "image/png"))).status).toBe(415);
    const big = new Uint8Array(400_001);
    big.set(PNG);
    expect((await send(uid, form("hello", [big]))).status).toBe(413);
    expect((await send(uid, form("hi", []))).status).toBe(422);
    expect((await SELF.fetch(`${ORIGIN}/api/report-problem`, { method: "POST", headers: { Origin: ORIGIN }, body: form("hello", []) })).status).toBe(401);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM feedback WHERE user_id = ?").bind(uid).first<{ n: number }>())?.n).toBe(0);
  });

  it("ไม่มีรูปก็ส่งได้ · แอดมินเห็นในคิวพร้อมจำนวนรูป", async () => {
    const uid = await mkUser();
    const res = await send(uid, form("ปุ่มหายในหน้าเพื่อน", []));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const q = await env.DB.prepare("SELECT (SELECT count(*) FROM feedback_images i WHERE i.feedback_id = f.id) AS images FROM feedback f WHERE id = ?").bind(id).first<{ images: number }>();
    expect(q?.images).toBe(0);
  });
});

describe("R2 (REPORTS) + ลบ 30 วัน + เพดานต่อวัน", () => {
  it("ไม่มี R2 (production ตอนนี้) = เก็บรูปใน D1 แทน · แอดมินเปิดได้เหมือนเดิม", async () => {
    const uid = await mkUser();
    const noR2 = { ...env, REPORTS: undefined } as Env;
    const ctx: Ctx = { env: noR2, db: env.DB, userId: uid, now: () => Date.now(), ip: null };
    const { id } = await submitReport(ctx, { message: "ไม่มี R2", images: [PNG] }, ANDROID);
    const r = await env.DB.prepare("SELECT r2_key, size FROM feedback_images WHERE feedback_id = ?").bind(id).first();
    expect(r).toEqual({ r2_key: null, size: PNG.byteLength });
    const admin = await mkUser({ admin: true });
    const img = await reportImage({ ...ctx, userId: admin }, id, 1);
    expect(img.mime).toBe("image/png");
    expect(new Uint8Array(img.body as ArrayBuffer)).toEqual(PNG);
    await expect(reportImage(ctx, id, 1)).rejects.toThrow();
  });

  it("มี REPORTS = เก็บรูปใน R2 (key report/<id>/<n>) ไม่เก็บใน D1 · ไม่ใช้ bucket MEDIA ของแชท · cron ลบทั้ง R2 และแถวเมื่อเกิน 30 วัน", async () => {
    const store = new Map<string, Uint8Array>();
    const deleted: string[] = [];
    const chatMedia: string[] = [];
    const MEDIA = { put: async (k: string) => void chatMedia.push(k) } as unknown as R2Bucket;
    const REPORTS = {
      put: async (k: string, v: Uint8Array) => void store.set(k, v),
      get: async () => null,
      delete: async (k: string | string[]) => void deleted.push(...(Array.isArray(k) ? k : [k])),
    } as unknown as R2Bucket;
    const uid = await mkUser();
    let now = Date.now();
    const ctx: Ctx = { env: { ...env, MEDIA, REPORTS } as Env, db: env.DB, userId: uid, now: () => now, ip: null };
    const { id } = await submitReport(ctx, { message: "รูปหน้าจอ R2", images: [JPEG] }, ANDROID);
    expect([...store.keys()]).toEqual([`report/${id}/1`]);
    expect(chatMedia).toEqual([]);
    const r = await env.DB.prepare("SELECT r2_key, data FROM feedback_images WHERE feedback_id = ?").bind(id).first();
    expect(r).toEqual({ r2_key: `report/${id}/1`, data: null });

    now += (REPORT_KEEP_DAYS - 1) * 86400_000;
    await cleanupReportImages(ctx);
    expect(deleted).toEqual([]);
    now += 2 * 86400_000;
    await cleanupReportImages(ctx);
    expect(deleted).toContain(`report/${id}/1`);
    expect(await env.DB.prepare("SELECT 1 FROM feedback_images WHERE feedback_id = ?").bind(id).first()).toBeNull();
    // ตัวรายงานยังอยู่ (ลบแค่รูป)
    expect(await env.DB.prepare("SELECT 1 AS x FROM feedback WHERE id = ?").bind(id).first()).toEqual({ x: 1 });
  });

  it("เพดานต่อคนต่อวัน: รูปเกินจำนวน/ขนาดรวม = 429 image_daily_limit · ไม่มีรูปยังส่งได้ · คนอื่นไม่โดนนับรวม", async () => {
    const uid = await mkUser();
    const other = await mkUser();
    const ctx: Ctx = { env, db: env.DB, userId: uid, now: () => Date.now(), ip: null };
    expect(REPORT_DAILY_IMAGES).toBe(6);
    expect(REPORT_DAILY_BYTES).toBe(1_500_000);
    await submitReport(ctx, { message: "รอบ 1", images: [PNG, PNG, PNG] }, ANDROID);
    await submitReport(ctx, { message: "รอบ 2", images: [PNG, PNG, PNG] }, ANDROID);
    await expect(submitReport(ctx, { message: "รอบ 3", images: [PNG] }, ANDROID)).rejects.toMatchObject({ code: "image_daily_limit", status: 429 });
    await expect(submitReport(ctx, { message: "ไม่มีรูป", images: [] }, ANDROID)).resolves.toMatchObject({ images: 0 });
    await expect(submitReport({ ...ctx, userId: other }, { message: "อีกคน", images: [PNG] }, ANDROID)).resolves.toMatchObject({ images: 1 });
    // ขนาดรวม: 4 × 399 KB > 1.5 MB
    const big = new Uint8Array(399_000);
    big.set(PNG);
    const u3 = await mkUser();
    const c3 = { ...ctx, userId: u3 };
    await submitReport(c3, { message: "ใหญ่ 1", images: [big, big, big] }, ANDROID);
    await expect(submitReport(c3, { message: "ใหญ่ 2", images: [big] }, ANDROID)).rejects.toMatchObject({ code: "image_daily_limit" });
  });
});
