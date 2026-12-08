/**
 * ล็อกอินทดสอบเฉพาะ preview (#esport-preview) — preview ยังไม่มี OAuth/Resend
 * เปิดเมื่อครบทุกข้อ: ตั้ง Worker secret PREVIEW_LOGIN_SECRET (≥ 24 ตัวอักษร) บน Worker preview เท่านั้น
 *   + host ลงท้าย .workers.dev หรือ localhost + SITE_URL ไม่ใช่โดเมน aaiixz.com
 * production (arena.aaiixz.com) ปิดเสมอแม้ใส่ secret ผิดที่ · ทุกการล็อกอินบันทึก admin_audit
 */
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { forbidden, invalid, notFound } from "../errors";
import { audit } from "../safety/traffic";
import { sha256 } from "./crypto";
import { EMAIL_RE } from "./email";
import { loginWithIdentity } from "./session";

/** secret ที่ยอม (≥ 24 ตัว): PREVIEW_LOGIN_SECRET (Kelvin) · EVAL_LOGIN_SECRET (workflow วัดผล สุ่มต่อรอบ) */
const secretsOf = (env: Pick<Env, "PREVIEW_LOGIN_SECRET" | "EVAL_LOGIN_SECRET">) => [env.PREVIEW_LOGIN_SECRET, env.EVAL_LOGIN_SECRET].filter((s): s is string => (s ?? "").length >= 24);

export function previewLoginEnabled(env: Pick<Env, "PREVIEW_LOGIN_SECRET" | "EVAL_LOGIN_SECRET" | "SITE_URL">, host: string): boolean {
  if (!secretsOf(env).length) return false;
  if ((env.SITE_URL ?? "").includes("aaiixz.com")) return false;
  const h = host.toLowerCase().split(":")[0];
  if (h.endsWith("aaiixz.com")) return false;
  return h.endsWith(".workers.dev") || h === "localhost" || h === "127.0.0.1" || h === "example.com";
}

export async function previewLogin(ctx: Ctx, req: Request, input: { email?: unknown; secret?: unknown }): Promise<string> {
  if (!previewLoginEnabled(ctx.env, new URL(req.url).host)) throw notFound();
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw invalid("invalid_email");
  const a = await sha256(String(input.secret ?? ""));
  const same = async (s: string | undefined) => {
    if ((s ?? "").length < 24) return false;
    const b = await sha256(s!);
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  };
  const viaEval = await same(ctx.env.EVAL_LOGIN_SECRET);
  if (!viaEval && !(await same(ctx.env.PREVIEW_LOGIN_SECRET))) throw forbidden("preview_login_denied");
  // workflow วัดผล (#esport-voice-ai-quality-eval-fix): บัญชี @eval.aaiixz.test เท่านั้น และไม่นับเพดานสมัครต่อ IP
  // (ทำได้เฉพาะ preview: previewLoginEnabled ปิดบน aaiixz.com เสมอ · production เพดานเดิมไม่เปลี่ยน)
  if (viaEval && !email.endsWith("@eval.aaiixz.test")) throw forbidden("preview_login_denied");
  const userId = await loginWithIdentity(viaEval ? { ...ctx, ip: null } : ctx, { provider: "email", email, emailVerified: true });
  await audit({ ...ctx, userId }, "preview_login", { email });
  return userId;
}
