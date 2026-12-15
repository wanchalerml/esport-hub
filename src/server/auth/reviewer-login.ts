/**
 * #reviewer-login (Kelvin ac5 16 ธ.ค. 01:54): ผู้ตรวจ Google Play ล็อกอินด้วยอีเมล + รหัสผ่าน (แทน Google) · หน้า /chat/login/review ไม่อยู่ในเมนู
 * กรอบความปลอดภัย:
 *  ① ปิดเป็นค่าเริ่ม: เปิดเมื่อ Worker var REVIEWER_LOGIN=on + มี REVIEWER_EMAILS + secret REVIEWER_PASSWORD_HASH ครบ (ปิด = 404 ไม่บอกว่ามี)
 *  ② อีเมลต้องอยู่ใน REVIEWER_EMAILS · รหัสเก็บเป็น PBKDF2-SHA256 hash (scripts/reviewer-password.mjs สร้างบนเครื่อง Kelvin · ไม่มีรหัสใน repo/log)
 *  ③ ผิด ≥ 5 ครั้ง/15 นาที/IP = 429 · ผิดรวม ≥ 10 ครั้ง/ชม. ต่ออีเมลผู้ตรวจ = ล็อก 1 ชม. (รหัสถูกก็ไม่รับ) · ผิดทุกครั้งเตือนผ่าน #error-alert
 *  ④ บัญชีผู้ใหญ่ (วันเกิดตั้งไว้) · ไม่ใช่แอดมินเสมอ · ไม่แตะเงิน/Premium · มีเพื่อนทดสอบ 1 คน + เซิร์ฟเวอร์ตัวอย่าง · ผู้ตรวจ 2 อีเมล = เพื่อนกัน (โทรหากันได้)
 *  ⑤ เซสชันแชทได้ทันที · shell: สัญญา docs/reviewer-login-contract.md (รอฝั่ง arena-superapp)
 * ไม่มี migration: นับครั้งผิดจาก admin_audit (action reviewer_login_fail · เก็บ IP เป็น hash) · แจ้งเตือนผ่าน client_errors/client_error_alerts เดิม
 */
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import type { Env } from "../env";
import { AppError, forbidden, notFound } from "../errors";
import { audit } from "../safety/traffic";
import { maybeAlert } from "../services/client-error-alert";
import { acceptLegal } from "../services/profiles";
import { createServer } from "../services/servers";
import { utcDay } from "../usage";
import { b64url, safeEqual, sha256 } from "./crypto";
import { EMAIL_RE } from "./email";
import { loginWithIdentity } from "./session";

export const REVIEWER_FAIL_MAX = 5;
export const REVIEWER_FAIL_WINDOW_MS = 15 * 60_000;
export const REVIEWER_LOCK_FAILS = 10;
export const REVIEWER_LOCK_MS = 60 * 60_000;
/** เพดาน PBKDF2 ของ Workers = 100,000 รอบ */
export const PBKDF2_ITER = 100_000;
export const REVIEWER_BIRTH = "1990-01-01";
export const REVIEWER_PROFILE = { username: "play_reviewer", name: "Play Reviewer" } as const;
/** เพื่อนทดสอบ: โดเมน .invalid (RFC 2606) = ไม่มีใครรับอีเมลได้ · ล็อกอินเองไม่ได้ (ไม่อยู่ใน allowlist) */
export const REVIEWER_FRIEND = { email: "arena-review-friend@reviewer.invalid", username: "arena_review_friend", name: "Arena Friend" } as const;
export const REVIEWER_SERVER_NAME = "Arena Review";
const ALERT_AREA = "reviewer_login";
const enc = new TextEncoder();

type RevEnv = Pick<Env, "REVIEWER_LOGIN" | "REVIEWER_EMAILS" | "REVIEWER_PASSWORD_HASH" | "SUPER_ADMIN_EMAILS">;

export const reviewerEmails = (env: Pick<Env, "REVIEWER_EMAILS">): string[] =>
  String(env.REVIEWER_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => EMAIL_RE.test(s));

export function reviewerLoginEnabled(env: RevEnv): boolean {
  return env.REVIEWER_LOGIN === "on" && reviewerEmails(env).length > 0 && parseHash(env.REVIEWER_PASSWORD_HASH) !== null;
}

/** รูป hash: pbkdf2-sha256$<รอบ>$<salt b64url>$<hash b64url> */
export function parseHash(stored: string | undefined): { iter: number; salt: Uint8Array<ArrayBuffer>; hash: string } | null {
  const m = /^pbkdf2-sha256\$(\d{4,6})\$([A-Za-z0-9_-]{16,})\$([A-Za-z0-9_-]{43})$/.exec(String(stored ?? "").trim());
  if (!m) return null;
  const iter = Number(m[1]);
  if (iter < 10_000 || iter > PBKDF2_ITER) return null;
  const b = atob(m[2].replace(/-/g, "+").replace(/_/g, "/") + "===".slice((m[2].length + 3) % 4));
  return { iter, salt: Uint8Array.from(b, (c) => c.charCodeAt(0)), hash: m[3] };
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return b64url(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}

/** ใช้ในเทสต์/สคริปต์ (สคริปต์ Node ทำแบบเดียวกันใน scripts/reviewer-password.mjs) */
export async function hashPassword(password: string, salt = crypto.getRandomValues(new Uint8Array(16)), iter = PBKDF2_ITER): Promise<string> {
  return `pbkdf2-sha256$${iter}$${b64url(salt)}$${await derive(password, salt, iter)}`;
}

export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const h = parseHash(stored);
  if (!h || !password || password.length > 256) return false;
  return safeEqual(await derive(password, h.salt, h.iter), h.hash);
}

const ipKey = async (ip: string | null | undefined) => (await sha256(`reviewer-ip:${ip ?? "none"}`)).slice(0, 16);

async function fails(ctx: Ctx, field: "ip" | "email", value: string, windowMs: number): Promise<number> {
  const r = await first<{ n: number }>(
    ctx.db,
    `SELECT count(*) AS n FROM admin_audit WHERE action = 'reviewer_login_fail' AND created_at > ? AND json_extract(detail, '$.${field}') = ?`,
    ctx.now() - windowMs,
    value,
  );
  return r?.n ?? 0;
}

/** บันทึกครั้งผิด (IP เป็น hash · อีเมลบันทึกเฉพาะที่อยู่ใน allowlist) + เตือนแอดมินทุกครั้ง (issue/วัน + push · คอมเมนต์ไม่ถี่กว่าชั่วโมงละครั้ง) */
async function recordFail(ctx: Ctx, ip: string, email: string | null, code: string, f: typeof fetch) {
  await audit({ ...ctx, userId: null }, "reviewer_login_fail", { ip, email, code });
  const now = ctx.now();
  await run(ctx.db, "INSERT INTO client_errors (at, day, area, code, page, user_hash) VALUES (?, ?, ?, ?, ?, ?)", now, utcDay(now), ALERT_AREA, code, "/login/review", `ip:${ip}`);
  await maybeAlert(ctx, ALERT_AREA, code, f, { threshold: 0 }).catch(() => "none");
}

export async function reviewerLogin(ctx: Ctx, input: { email?: unknown; password?: unknown }, f: typeof fetch = fetch): Promise<string> {
  if (!reviewerLoginEnabled(ctx.env)) throw notFound();
  const ip = await ipKey(ctx.ip);
  if ((await fails(ctx, "ip", ip, REVIEWER_FAIL_WINDOW_MS)) >= REVIEWER_FAIL_MAX) throw new AppError("rate_limited", 429);
  const email = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  const allowed = reviewerEmails(ctx.env).includes(email);
  const superAdmin = String(ctx.env.SUPER_ADMIN_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).includes(email);
  if (allowed && (await fails(ctx, "email", email, REVIEWER_LOCK_MS)) >= REVIEWER_LOCK_FAILS) {
    await recordFail(ctx, ip, email, "locked", f);
    throw new AppError("reviewer_locked", 429);
  }
  // คำนวณ hash ทุกครั้ง (แม้อีเมลไม่อยู่ใน allowlist) ให้เวลาตอบใกล้กัน
  const ok = await verifyPassword(password, ctx.env.REVIEWER_PASSWORD_HASH);
  if (!allowed || superAdmin || !ok) {
    await recordFail(ctx, ip, allowed ? email : null, allowed ? "bad_password" : "not_allowed", f);
    throw forbidden("reviewer_login_denied");
  }
  const userId = await loginWithIdentity(ctx, { provider: "email", email, emailVerified: true }, { via: "other" });
  await setupReviewer(ctx, userId);
  await audit({ ...ctx, userId }, "reviewer_login", { ip });
  return userId;
}

/** โปรไฟล์ผู้ใหญ่ที่ onboard แล้ว (ไม่ผ่านโค้ดเบต้า) · ไม่แตะบัญชีที่ตั้งชื่อเองแล้ว */
async function adultProfile(ctx: Ctx, userId: string, username: string, name: string) {
  const now = ctx.now();
  const p = await first<{ onboarded_at: number | null }>(ctx.db, "SELECT onboarded_at FROM profiles WHERE id = ?", userId);
  if (p?.onboarded_at) return;
  const taken = await first(ctx.db, "SELECT 1 AS x FROM profiles WHERE username = ? AND id <> ?", username, userId);
  await run(
    ctx.db,
    `UPDATE profiles SET birth_date = ?, age_group = 'adult', country_zone = 'th', username = ?, display_name = ?,
       parental_consent = 'not_required', onboarded_at = ?, updated_at = ? WHERE id = ?`,
    REVIEWER_BIRTH,
    taken ? `${username}_${userId.slice(0, 4)}` : username,
    name,
    now,
    now,
    userId,
  );
  await acceptLegal(ctx, userId);
}

/** ไม่ใช่แอดมินเสมอ + เพื่อนทดสอบ + เซิร์ฟเวอร์ตัวอย่าง (ทำซ้ำได้) */
export async function setupReviewer(ctx: Ctx, userId: string) {
  await run(ctx.db, "DELETE FROM app_admins WHERE user_id = ?", userId);
  await adultProfile(ctx, userId, REVIEWER_PROFILE.username, REVIEWER_PROFILE.name);
  const friendId = await loginWithIdentity(ctx, { provider: "email", email: REVIEWER_FRIEND.email, emailVerified: true }, { via: "other" });
  await run(ctx.db, "DELETE FROM app_admins WHERE user_id = ?", friendId);
  await adultProfile(ctx, friendId, REVIEWER_FRIEND.username, REVIEWER_FRIEND.name);
  const [a, b] = userId < friendId ? [userId, friendId] : [friendId, userId];
  await run(ctx.db, "INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", a, b, ctx.now());
  const has = await first<{ id: string }>(ctx.db, "SELECT id FROM servers WHERE owner_id = ? AND name = ?", userId, REVIEWER_SERVER_NAME);
  const serverId = has?.id ?? (await createServer({ ...ctx, userId }, { name: REVIEWER_SERVER_NAME, country_zone: "th", description: null }));
  await run(ctx.db, "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING", serverId, friendId, ctx.now());
  // ผู้ตรวจหลายอีเมล (เช่น 2 เครื่องโทรหากัน): บัญชีผู้ตรวจที่เคยล็อกอินแล้วเป็นเพื่อนกัน + อยู่เซิร์ฟเวอร์ตัวอย่างของกันและกัน
  for (const email of reviewerEmails(ctx.env)) {
    const o = await first<{ id: string }>(ctx.db, "SELECT id FROM users WHERE email = ?", email);
    if (!o || o.id === userId) continue;
    const [x, y] = userId < o.id ? [userId, o.id] : [o.id, userId];
    await run(ctx.db, "INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", x, y, ctx.now());
    await run(ctx.db, "INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING", serverId, o.id, ctx.now());
  }
}

