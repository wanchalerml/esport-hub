import { assertSignupAllowed } from "../safety/signup-cap";
import type { Ctx } from "../ctx";
import { first, run, uuid } from "../db";
import { googlePictureUrl } from "../services/avatar-url";
import { ensureProfile } from "../services/profiles";
import { randomToken, safeEqual, sha256 } from "./crypto";
import { touchSession } from "../safety/traffic";

export const SESSION_COOKIE = "__Host-eh_sid";
export const CSRF_COOKIE = "__Host-eh_csrf";
export const CSRF_HEADER = "x-csrf-token";
const SESSION_TTL_MS = 30 * 24 * 3600_000;
const TOUCH_EVERY_MS = 24 * 3600_000;

export interface Session {
  userId: string;
  csrf: string;
}

export async function createSession(ctx: Ctx, userId: string): Promise<{ token: string; csrf: string; expires: number }> {
  const token = randomToken();
  const csrf = randomToken(24);
  const now = ctx.now();
  const expires = now + SESSION_TTL_MS;
  await run(
    ctx.db,
    "INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
    await sha256(token),
    userId,
    csrf,
    now,
    expires,
    now,
  );
  return { token, csrf, expires };
}

/** ตรวจ session จาก cookie · ต่ออายุแบบเลื่อน (เขียน D1 อย่างมากวันละครั้ง) */
/**
 * cache session สั้น ๆ ใน isolate (#esport-speed): แตะหลายหน้า/คำขอติดกัน (หน้า + /api/chats + WebSocket) ไม่ต้องถาม D1 ซ้ำ
 * เก็บแค่ผลที่ "ใช้ได้" ≤ 10 วิ · ออกจากระบบใน isolate เดียวกัน = ลบทันที · สถานะบัญชี (ระงับ/ลบ/อายุ) ยังตรวจกับ D1 ทุกคำขอเหมือนเดิม
 */
const SESSION_CACHE_MS = 10_000;
const sessionCache = new Map<string, { s: Session; exp: number; at: number }>();
export function clearSessionCache() {
  sessionCache.clear();
}

export async function readSession(db: D1Database, token: string | undefined | null, now = Date.now()): Promise<Session | null> {
  if (!token || token.length > 100) return null;
  const hash = await sha256(token);
  const hit = sessionCache.get(hash);
  if (hit && now - hit.at < SESSION_CACHE_MS && hit.exp > now) return hit.s;
  if (hit) sessionCache.delete(hash);
  const s = await first<{ user_id: string; csrf: string; expires_at: number; last_seen_at: number }>(
    db,
    "SELECT user_id, csrf, expires_at, last_seen_at FROM sessions WHERE id_hash = ?",
    hash,
  );
  if (!s || s.expires_at <= now) return null;
  if (now - s.last_seen_at > TOUCH_EVERY_MS) {
    try {
      await run(db, "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id_hash = ?", now, now + SESSION_TTL_MS, hash);
      await touchSession(db, token, now);
    } catch (e) {
      // ช่วงย้าย D1 (อ่านอย่างเดียว): ต่ออายุรอบหน้าแทน ไม่ทำให้หน้าพัง
      if ((e as { code?: string }).code !== "maintenance") throw e;
    }
  }
  const out = { userId: s.user_id, csrf: s.csrf };
  if (sessionCache.size > 2000) sessionCache.clear();
  sessionCache.set(hash, { s: out, exp: s.expires_at, at: now });
  return out;
}

export async function destroySession(db: D1Database, token: string | undefined | null) {
  if (!token) return;
  const hash = await sha256(token);
  sessionCache.delete(hash);
  await run(db, "DELETE FROM sessions WHERE id_hash = ?", hash);
}

export function csrfOk(session: Session | null, header: string | null): boolean {
  return !!session && !!header && safeEqual(session.csrf, header);
}

/**
 * ผูกตัวตนจาก OAuth/อีเมล เข้ากับบัญชี:
 * 1) เคยผูก provider นี้แล้ว → บัญชีเดิม
 * 2) อีเมลยืนยันแล้วตรงกับบัญชีเดิม → ผูกเพิ่ม
 * 3) ไม่งั้นสร้างบัญชีใหม่
 */
export async function loginWithIdentity(
  ctx: Ctx,
  id: {
    provider: "google" | "email";
    providerAccountId?: string;
    email: string | null;
    emailVerified: boolean;
    name?: string | null;
    avatarUrl?: string | null;
  },
): Promise<string> {
  const now = ctx.now();
  if (id.provider !== "email" && id.providerAccountId) {
    const acc = await first<{ user_id: string }>(
      ctx.db,
      "SELECT user_id FROM auth_accounts WHERE provider = ? AND provider_account_id = ?",
      id.provider,
      id.providerAccountId,
    );
    if (acc) {
      await fillMissingAvatar(ctx, acc.user_id, id.avatarUrl);
      return acc.user_id;
    }
  }
  let userId: string | null = null;
  if (id.email && id.emailVerified) {
    const u = await first<{ id: string }>(ctx.db, "SELECT id FROM users WHERE email = ?", id.email);
    if (u) {
      userId = u.id;
      await run(ctx.db, "UPDATE users SET email_verified = 1 WHERE id = ?", u.id);
    }
  }
  if (!userId) {
    // เพดานสร้างบัญชีใหม่ต่อ IP ต่อวัน (#esport-signup-cap) — บัญชีเดิมล็อกอินได้เสมอ
    await assertSignupAllowed(ctx);
    userId = uuid();
    const emailFree = id.email && !(await first(ctx.db, "SELECT 1 AS x FROM users WHERE email = ?", id.email));
    await run(
      ctx.db,
      "INSERT INTO users (id, email, email_verified, created_at) VALUES (?, ?, ?, ?)",
      userId,
      emailFree ? id.email : null,
      emailFree && id.emailVerified ? 1 : 0,
      now,
    );
  }
  if (id.provider !== "email" && id.providerAccountId) {
    await run(
      ctx.db,
      "INSERT INTO auth_accounts (provider, provider_account_id, user_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      id.provider,
      id.providerAccountId,
      userId,
      now,
    );
  }
  await ensureProfile(ctx, userId, id.name ?? (id.email ? id.email.split("@")[0] : null), id.avatarUrl ?? null);
  await fillMissingAvatar(ctx, userId, id.avatarUrl);
  return userId;
}

/** #avatar-fix: บัญชีเดิมที่ยังไม่มีรูป Google (เช่นสมัครผ่าน SSO ก่อนส่ง picture) → เติมตอนล็อกอิน · มีอยู่แล้วไม่ทับ */
async function fillMissingAvatar(ctx: Ctx, userId: string, url: string | null | undefined) {
  const pic = googlePictureUrl(url);
  if (pic) await run(ctx.db, "UPDATE profiles SET avatar_url = ? WHERE id = ? AND avatar_url IS NULL", pic, userId);
}
