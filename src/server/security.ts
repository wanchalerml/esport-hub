/**
 * Security headers + CORS (#esport-name)
 * - origin ที่อนุญาต = SITE_URL (production: https://arena.aaiixz.com) เท่านั้น · ไม่ตั้ง SITE_URL (preview/local) = origin ของคำขอเอง
 * - cookie session เป็น __Host- (host-only: ไม่มี Domain=) จึงไม่ชนกับเกม AaiixZ บน aaiixz.com
 */
import { shellOrigins } from "./auth/sso";
import type { Env } from "./env";

/** #arena-unread-api: endpoint เดียวที่ shell (SHELL_ORIGINS · ค่าเริ่ม https://app.aaiixz.com) อ่านข้ามโดเมนพร้อม cookie ได้ · GET เท่านั้น */
export const SHELL_CORS_PATHS = new Set(["/api/shell/unread"]);
const shellCorsOrigin = (env: Env, req: Request): string | null => {
  const o = req.headers.get("Origin");
  return o && SHELL_CORS_PATHS.has(new URL(req.url).pathname) && shellOrigins(env).includes(o) ? o : null;
};

export function allowedOrigin(env: Env, req: Request): string {
  return env.SITE_URL ? new URL(env.SITE_URL).origin : new URL(req.url).origin;
}

/** CSP ของหน้าเว็บ (Next.js ยังต้องใช้ inline script/style สำหรับ hydration) */
export function pageCsp(origin: string): string {
  const host = new URL(origin).host;
  const ws = origin.startsWith("https:") ? `wss://${host}` : `ws://${host}`;
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://lh3.googleusercontent.com", // ปกเกมผ่าน /m/c/ ของเราเอง (#esport-lumivara-logo)
    "font-src 'self'",
    `connect-src 'self' ${ws}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** CSP ของ API/ไฟล์สื่อ (ไม่ใช่ HTML) */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; sandbox";

export const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  // โทร (#esport-p2): อนุญาตกล้อง/ไมค์/แชร์จอเฉพาะเว็บเราเอง
  "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** ใส่ security headers + CORS (ACAO เฉพาะ origin ที่อนุญาต) */
export function withSecurity(res: Response, env: Env, req: Request, kind: "page" | "api"): Response {
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  const origin = allowedOrigin(env, req);
  for (const [k, v] of Object.entries(BASE_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  if (!out.headers.has("Content-Security-Policy")) out.headers.set("Content-Security-Policy", kind === "page" ? pageCsp(origin) : API_CSP);
  if (kind === "api") {
    out.headers.append("Vary", "Origin");
    const allow = req.headers.get("Origin") === origin ? origin : req.method === "GET" ? shellCorsOrigin(env, req) : null;
    if (allow) {
      out.headers.set("Access-Control-Allow-Origin", allow);
      out.headers.set("Access-Control-Allow-Credentials", "true");
    }
  }
  return out;
}

/** preflight: อนุญาตเฉพาะ origin ของ arena */
export function preflight(env: Env, req: Request): Response {
  const origin = allowedOrigin(env, req);
  const shell = shellCorsOrigin(env, req);
  if (shell && req.headers.get("Access-Control-Request-Method") === "GET")
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Origin": shell, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "600", Vary: "Origin" },
    });
  if (req.headers.get("Origin") !== origin) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
      "Access-Control-Allow-Headers": "Content-Type, x-csrf-token",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
}
