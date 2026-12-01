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
  await sendLoginEmail(ctx, email, link, origin);
  return {};
}

/** ส่งอีเมลผ่าน Resend (แผนฟรี) — ใช้ทั้งลิงก์ล็อกอินและอีเมลผู้ปกครอง */
export async function sendEmail(ctx: Ctx, to: string, subject: string, text: string, html?: string) {
  const key = ctx.env.RESEND_API_KEY;
  if (!key) throw new AppError("email_not_configured", 503);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ctx.env.EMAIL_FROM ?? "AaiixZ Arena <login@example.com>", to: [to], subject, text, ...(html ? { html } : {}) }),
  });
  if (!res.ok) throw new AppError("email_send_failed", 502);
}

const LOGIN_SUBJECT = "ลิงก์เข้าสู่ระบบ AaiixZ Arena / Your AaiixZ Arena login link";

function loginText(link: string) {
  return `กดลิงก์นี้เพื่อเข้าสู่ระบบ (ใช้ได้ 15 นาที ครั้งเดียว)\nUse this link to log in (valid 15 minutes, once):\n\n${link}\n\nถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร / If you didn't request this, ignore this email.`;
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * อีเมลล็อกอินแบบ HTML พร้อมโลโก้ (#esport-logo) — รูปมาจาก origin ของแอปเอง (arena.aaiixz.com) เท่านั้น
 * ใช้ PNG (logo-email.png จากโลโก้ระดับกลาง) เพราะโปรแกรมอีเมลส่วนใหญ่ไม่แสดง SVG · ไม่มีรูป/ฟอนต์/ตัวติดตามจากโดเมนอื่น
 */
export function loginEmailHtml(link: string, origin: string): string {
  const logo = `${origin}/icons/logo-email.png`;
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#0e1016;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#e8e8f0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#171a23;border-radius:16px">
<tr><td style="padding:24px;text-align:center"><img src="${esc(logo)}" alt="AaiixZ Arena" width="72" height="72" style="border-radius:16px;display:inline-block"></td></tr>
<tr><td style="padding:0 24px 8px;font-size:16px;line-height:1.6">กดปุ่มเพื่อเข้าสู่ระบบ (ใช้ได้ 15 นาที ครั้งเดียว)<br>Tap the button to log in (valid 15 minutes, once).</td></tr>
<tr><td style="padding:16px 24px;text-align:center"><a href="${esc(link)}" style="display:inline-block;background:#6c47ff;color:#fff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:10px">เข้าสู่ระบบ / Log in</a></td></tr>
<tr><td style="padding:0 24px 24px;font-size:13px;color:#9aa0b4">ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร / If you didn't request this, ignore this email.</td></tr>
</table></body></html>`;
}

async function sendLoginEmail(ctx: Ctx, to: string, link: string, origin: string) {
  await sendEmail(ctx, to, LOGIN_SUBJECT, loginText(link), loginEmailHtml(link, origin));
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
