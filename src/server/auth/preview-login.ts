/**
 * ล็อกอินทดสอบเฉพาะ preview (#esport-preview) — preview ยังไม่มี OAuth/Resend
 * เปิดเมื่อครบทุกข้อ: ตั้ง Worker secret PREVIEW_LOGIN_SECRET (≥ 24 ตัวอักษร) บน Worker preview เท่านั้น
 *   + host ลงท้าย .workers.dev หรือ localhost + SITE_URL ไม่ใช่โดเมน aaiixz.com
 * production (arena.aaiixz.com) ปิดเสมอแม้ใส่ secret ผิดที่ · ทุกการล็อกอินบันทึก admin_audit
 * #preview-test-account: ล็อกอินได้เฉพาะบัญชีใน e2e/fixtures/preview-accounts.json (2 บัญชี · เพื่อนกันอัตโนมัติ · onboard แล้ว · ไม่ใช่แอดมิน)
 *   + ARENA_ENV=production (ตั้งใน wrangler env.production) = ปิด · rate limit/ข้อจำกัดบัญชีใหม่เหมือนผู้ใช้ปกติ
 */
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { forbidden, invalid, notFound } from "../errors";
import { audit } from "../safety/traffic";
import { sha256 } from "./crypto";
import { EMAIL_RE } from "./email";
import { loginWithIdentity } from "./session";
import { first, run } from "../db";
import { completeOnboarding } from "../services/profiles";
import fixture from "../../../e2e/fixtures/preview-accounts.json";

export const PREVIEW_ACCOUNTS: readonly { key: string; email: string; username: string; name: string }[] = fixture.accounts;

export function previewLoginEnabled(env: Pick<Env, "PREVIEW_LOGIN_SECRET" | "SITE_URL" | "ARENA_ENV">, host: string): boolean {
  if (env.ARENA_ENV === "production") return false;
  const secret = env.PREVIEW_LOGIN_SECRET ?? "";
  if (secret.length < 24) return false;
  if ((env.SITE_URL ?? "").includes("aaiixz.com")) return false;
  const h = host.toLowerCase().split(":")[0];
  if (h.endsWith("aaiixz.com")) return false;
  return h.endsWith(".workers.dev") || h === "localhost" || h === "127.0.0.1" || h === "example.com";
}

export async function previewLogin(ctx: Ctx, req: Request, input: { email?: unknown; secret?: unknown }): Promise<string> {
  if (!previewLoginEnabled(ctx.env, new URL(req.url).host)) throw notFound();
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw invalid("invalid_email");
  const acct = PREVIEW_ACCOUNTS.find((a) => a.email === email);
  if (!acct) throw forbidden("preview_login_denied");
  if ((ctx.env.SUPER_ADMIN_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).includes(email)) throw forbidden("preview_login_denied");
  const [a, b] = await Promise.all([sha256(String(input.secret ?? "")), sha256(ctx.env.PREVIEW_LOGIN_SECRET ?? "")]);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (diff !== 0) throw forbidden("preview_login_denied");
  const userId = await loginWithIdentity(ctx, { provider: "email", email, emailVerified: true }, { via: "other" });
  await setupPreviewAccount(ctx, userId, acct);
  await audit({ ...ctx, userId }, "preview_login", { email });
  return userId;
}

/** onboard (ผู้ใหญ่ · โซนไทย) + เพื่อนกับบัญชีทดสอบอีกบัญชี + ไม่ใช่แอดมินเสมอ — ทำซ้ำได้ */
async function setupPreviewAccount(ctx: Ctx, userId: string, acct: (typeof PREVIEW_ACCOUNTS)[number]) {
  await run(ctx.db, "DELETE FROM app_admins WHERE user_id = ?", userId);
  const p = await first<{ username: string | null }>(ctx.db, "SELECT username FROM profiles WHERE id = ?", userId);
  if (p && !p.username) {
    await completeOnboarding({ ...ctx, userId }, { birth_date: "1995-05-05", country_zone: "th", username: acct.username, display_name: acct.name }).catch(() => null);
  }
  for (const other of PREVIEW_ACCOUNTS) {
    if (other.email === acct.email) continue;
    const o = await first<{ id: string }>(ctx.db, "SELECT id FROM users WHERE email = ?", other.email);
    if (!o) continue;
    const [a, b] = userId < o.id ? [userId, o.id] : [o.id, userId];
    await run(ctx.db, "INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", a, b, ctx.now());
  }
}
