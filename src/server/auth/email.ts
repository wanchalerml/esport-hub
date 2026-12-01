import type { Ctx } from "../ctx";
import { first, run } from "../db";
import { AppError, invalid } from "../errors";
import { randomToken, sha256 } from "./crypto";
import { loginWithIdentity } from "./session";

const TOKEN_TTL_MS = 15 * 60_000;
const MAX_PER_HOUR = 5;
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/home";
}

/** ส่งลิงก์เข้าสู่ระบบ · คืน link เฉพาะเมื่อ DEV_EMAIL_ECHO=1 (local/test) */
export async function requestEmailLink(ctx: Ctx, emailRaw: string, origin: string, nextRaw?: string | null): Promise<{ devLink?: string }> {
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw invalid("invalid_email");
  const now = ctx.now();
  const recent = await first<{ n: number }>(
    ctx.db,
    "SELECT count(*) AS n FROM email_tokens WHERE email = ? AND created_at > ?",
    email,
    now - 3600_000,
  );
  if ((recent?.n ?? 0) >= MAX_PER_HOUR) throw new AppError("rate_limited", 429);
  const token = randomToken();
  await run(
    ctx.db,
    "INSERT INTO email_tokens (token_hash, email, next_path, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    await sha256(token),
    email,
    safeNext(nextRaw),
    now,
    now + TOKEN_TTL_MS,
  );
  const link = `${origin}/api/auth/email/verify?token=${encodeURIComponent(token)}`;
  if (ctx.env.DEV_EMAIL_ECHO === "1") return { devLink: link };
  await sendLoginEmail(ctx, email, link);
  return {};
}

/** ส่งอีเมลผ่าน Resend (แผนฟรี) — ใช้ทั้งลิงก์ล็อกอินและอีเมลผู้ปกครอง */
export async function sendEmail(ctx: Ctx, to: string, subject: string, text: string) {
  const key = ctx.env.RESEND_API_KEY;
  if (!key) throw new AppError("email_not_configured", 503);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ctx.env.EMAIL_FROM ?? "AaiixZ Arena <login@example.com>", to: [to], subject, text }),
  });
  if (!res.ok) throw new AppError("email_send_failed", 502);
}

async function sendLoginEmail(ctx: Ctx, to: string, link: string) {
  await sendEmail(
    ctx,
    to,
    "ลิงก์เข้าสู่ระบบ AaiixZ Arena / Your AaiixZ Arena login link",
    `กดลิงก์นี้เพื่อเข้าสู่ระบบ (ใช้ได้ 15 นาที ครั้งเดียว)\nUse this link to log in (valid 15 minutes, once):\n\n${link}\n\nถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร / If you didn't request this, ignore this email.`,
  );
}

/** ใช้ token ได้ครั้งเดียว (UPDATE ... RETURNING แบบมีเงื่อนไข) */
export async function consumeEmailToken(ctx: Ctx, token: string): Promise<{ userId: string; next: string }> {
  const row = await first<{ email: string; next_path: string }>(
    ctx.db,
    `UPDATE email_tokens SET used_at = ?1 WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1
     RETURNING email, next_path`,
    ctx.now(),
    await sha256(token),
  );
  if (!row) throw invalid("link_invalid");
  const userId = await loginWithIdentity(ctx, { provider: "email", email: row.email, emailVerified: true });
  return { userId, next: row.next_path };
}
