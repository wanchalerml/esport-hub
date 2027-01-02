import { makeCtx, type Ctx } from "./ctx";
import type { Env } from "./env";
import { AppError } from "./errors";
import { allowedOrigin, shellWriteOk } from "./security";
import { CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, csrfOk, type Session } from "./auth/session";
import { readSessionChecked } from "./auth/reviewer-login";
import { clearReviewerFlagCookie } from "./auth/reviewer-emails";

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) return json({ error: e.code }, e.status);
  console.error(e);
  return json({ error: "internal_error" }, 500);
}

export function sessionCookies(token: string, csrf: string, expires: number): string[] {
  const exp = new Date(expires).toUTCString();
  return [
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=${exp}`,
    `${CSRF_COOKIE}=${csrf}; Path=/; Secure; SameSite=Strict; Expires=${exp}`,
  ];
}

export function clearSessionCookies(): string[] {
  return [
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    `${CSRF_COOKIE}=; Path=/; Secure; SameSite=Strict; Max-Age=0`,
    clearReviewerFlagCookie(),
  ];
}

export function siteOrigin(env: Env, req: Request): string {
  return allowedOrigin(env, req);
}

/** Origin ต้องตรงกับเว็บเราเอง (กัน CSRF / Cross-Site WebSocket Hijacking) · production = arena หรือ chat.aaiixz.com ตามโดเมนที่คำขอเข้ามา (ข้ามกันไม่ได้ · #chat-domain) */
export function sameOrigin(env: Env, req: Request): boolean {
  const origin = req.headers.get("Origin");
  if (!origin) return req.headers.get("Sec-Fetch-Site") === "same-origin";
  return origin === allowedOrigin(env, req);
}

export interface RequestState {
  ctx: Ctx;
  session: Session | null;
  token: string | null;
}

export async function loadRequest(env: Env, req: Request): Promise<RequestState> {
  const token = parseCookies(req.headers.get("Cookie"))[SESSION_COOKIE] ?? null;
  const session = await readSessionChecked(env, token);
  const ip = req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ?? null;
  return { ctx: makeCtx(env, session?.userId ?? null, ip), session, token };
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** mutation ต้องมา same-origin และ (ถ้าล็อกอิน) มี x-csrf-token ตรงกับ session · ยกเว้นคำขอจาก shell ตาม shellWriteOk */
export function checkCsrf(env: Env, req: Request, st: RequestState): AppError | null {
  if (!MUTATING.has(req.method)) return null;
  if (shellWriteOk(env, req)) return null; // #arena-phase4-chat: shell app.aaiixz.com (security.ts)
  if (!sameOrigin(env, req)) return new AppError("csrf_origin", 403);
  if (st.session && !csrfOk(st.session, req.headers.get(CSRF_HEADER))) return new AppError("csrf_token", 403);
  return null;
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AppError("bad_json", 400);
  }
}

/** cookie ภาษา (host-only · ไม่ใช่ข้อมูลลับ) — ตั้งจากตัวเลือก/โปรไฟล์ · บน origin ของ shell (app.aaiixz.com/chat) Path=/chat (สัญญา nav.js §7 ไม่ทับคุกกี้ของแอป) */
export function langCookie(locale: string, onShell = false): string {
  return `lang=${encodeURIComponent(locale)}; Path=${onShell ? "/chat" : "/"}; Max-Age=31536000; SameSite=Lax; Secure`;
}

/** ภาษาที่เลือกไว้: arena_lang (ตัวเลือกเดียวของทั้งแอป · มีเฉพาะบน app.aaiixz.com · สัญญา nav.js §7) → lang ของแชทเอง */
export function langCookieValue(req: Request): string | null {
  return cookieValue(req, "arena_lang") ?? cookieValue(req, "lang");
}

export function cookieValue(req: Request, name: string): string | null {
  const v = parseCookies(req.headers.get("Cookie"))[name];
  return v === undefined ? null : decodeURIComponent(v);
}
