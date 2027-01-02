/**
 * Security headers + CORS (#esport-name)
 * - origin ที่อนุญาต = ของโดเมนที่คำขอเข้ามาเท่านั้น และต้องอยู่ในรายการคงที่ SITE_URL + WEB_ORIGINS (production: arena + chat.aaiixz.com · #chat-domain) · ไม่ตั้ง SITE_URL (preview/local) = origin ของคำขอเอง
 * - cookie session เป็น __Host- (host-only: ไม่มี Domain=) จึงไม่ชนกับเกม AaiixZ บน aaiixz.com
 */
import { shellOrigins } from "./auth/sso";
import type { Env } from "./env";
import { navConfig, navScriptOrigin } from "@/lib/shell-nav";
import { webOrigins } from "@/lib/web-origins";

/**
 * #arena-phase4-chat (arena-superapp docs/notify-contract.md §1): endpoint ที่ shell (SHELL_ORIGINS · ค่าเริ่ม https://app.aaiixz.com)
 * เรียกข้ามโดเมนพร้อม cookie ได้ — เฉพาะ path + method ในรายการนี้ · origin ตรงตัว (ไม่มี *) · endpoint อื่นยัง same-origin
 */
export const SHELL_CORS: Record<string, readonly string[]> = {
  "/api/shell/unread": ["GET"],
  "/api/push": ["GET"],
  "/api/push/subscriptions": ["POST", "DELETE"],
  // #call-push-fcm: แอป Android (Capacitor) ลงทะเบียน token FCM จาก shell ได้แบบเดียวกับ subscription web push
  "/api/push/fcm": ["POST", "DELETE"],
  // ทดสอบสายเข้า + รายงานผลจากแอป (shell /me ลิงก์มา)
  "/api/push/test-call": ["GET", "POST"],
  "/api/push/test-call/result": ["POST"],
  // #call-decline-path: ปุ่มปฏิเสธสายของแอป Android (ChatApi.decline · ไม่มี csrf token)
  "/api/call/decline": ["POST"],
  // #fcm-project-endpoint: /me ของ shell + callreport ของแอปอ่านว่า FCM ใช้โปรเจกต์ถูกไหม
  "/api/push/fcm-project": ["GET"],
};
/** origin ของ shell ถ้าคำขอนี้ (path + method) เปิดให้ shell · ไม่งั้น null */
export function shellCorsOrigin(env: Env, req: Request, method = req.method): string | null {
  const o = req.headers.get("Origin");
  const methods = SHELL_CORS[new URL(req.url).pathname];
  return o && methods?.includes(method) && shellOrigins(env).includes(o) ? o : null;
}

/**
 * เขียนจาก shell โดยไม่มี x-csrf-token (อ่าน cookie __Host-eh_csrf ข้ามโฮสต์ไม่ได้): ต้องครบทุกข้อ
 * Origin ∈ SHELL_ORIGINS + path/method ในรายการ · content-type application/json (บังคับ preflight ที่ผ่านเฉพาะ shell) · Sec-Fetch-Site same-site หรือไม่มี
 */
export function shellWriteOk(env: Env, req: Request): boolean {
  if (!shellCorsOrigin(env, req)) return false;
  if (!(req.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) return false;
  const sfs = req.headers.get("Sec-Fetch-Site");
  return sfs === null || sfs === "same-site";
}

/**
 * origin เดียวที่คำขอนี้ใช้ได้ (CSRF · CORS · CSP · WebSocket · ลิงก์ในอีเมล · redirect_uri ของ Google)
 * #chat-domain: เข้าทางโดเมนไหนในรายการ = ใช้ของโดเมนนั้นเท่านั้น → หน้าใน arena เขียนผ่าน chat ไม่ได้ และกลับกัน
 * ค่าที่คืนมาจากรายการคงที่เสมอ · โฮสต์นอกรายการ = SITE_URL (ไม่ใช้ค่า Host ที่ส่งมา)
 */
export function allowedOrigin(env: Env, req: Request): string {
  const own = new URL(req.url).origin;
  if (!env.SITE_URL) return own;
  // #arena-chat-same-origin: app.aaiixz.com/chat/* ถูกส่งมาที่ Worker นี้ด้วย Worker route (เฉพาะ /chat*) = เว็บเราเองบน origin ของ shell
  if (own === navConfig(env).shell) return own;
  const list = webOrigins(env);
  return list.find((o) => o === own) ?? list[0];
}

/** CSP ของหน้าเว็บ (Next.js ยังต้องใช้ inline script/style สำหรับ hydration) */
export function pageCsp(origin: string, shellScript?: string): string {
  const host = new URL(origin).host;
  const ws = origin.startsWith("https:") ? `wss://${host}` : `ws://${host}`;
  return [
    "default-src 'self'",
    // #arena-nav-chat: แถบล่าง Super Apps (nav.js) จาก shell เท่านั้น — โหลดเฉพาะโหมด ?app=superapp
    `script-src 'self' 'unsafe-inline'${shellScript ? ` ${shellScript}` : ""}`,
    // #nav-early-css: /_shell/nav-early.css จาก shell (origin เดียวกับ nav.js)
    `style-src 'self' 'unsafe-inline'${shellScript ? ` ${shellScript}` : ""}`,
    "img-src 'self' data: blob: https://lh3.googleusercontent.com", // ปกเกมผ่าน /m/c/ ของเราเอง (#esport-lumivara-logo)
    "font-src 'self'",
    // ข้อความเสียง/เสียงผู้ช่วยเล่นจาก blob: (โหลดผ่าน fetch ที่ตรวจสิทธิ์แล้ว) — ไม่มีบรรทัดนี้ = ตกไปใช้ default-src 'self'
    // ซึ่งไม่รวม blob: → เบราว์เซอร์บล็อก media ทุกไฟล์ (NotSupportedError · #esport-voice-play-bug)
    "media-src 'self' blob:",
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
  // แชร์ตำแหน่ง (#chat-composer-plus): ขอสิทธิ์ตอนกดปุ่มเท่านั้น · เฉพาะเว็บเราเอง
  "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self), geolocation=(self)",
  "Cross-Origin-Opener-Policy": "same-origin",
  // #arena-hsts (แผน v44): บังคับ HTTPS 1 วันก่อน (ค่อยเสนอ 1 ปีภายหลัง) · ห้าม includeSubDomains/preload — โดเมนอื่นของ aaiixz.com ไม่ใช่ของแชท
  "Strict-Transport-Security": "max-age=86400",
};

/** #arena-hsts: response ที่ worker สร้างเองก่อนถึง router/Next (redirect 302/308 · 404) → ได้ BASE_HEADERS + CSP แบบ API (ไม่มี body ที่เป็น HTML) */
export function withBaseHeaders(res: Response): Response {
  for (const [k, v] of Object.entries(BASE_HEADERS)) if (!res.headers.has(k)) res.headers.set(k, v);
  if (!res.headers.has("Content-Security-Policy")) res.headers.set("Content-Security-Policy", API_CSP);
  return res;
}

/** ใส่ security headers + CORS (ACAO เฉพาะ origin ที่อนุญาต) */
export function withSecurity(res: Response, env: Env, req: Request, kind: "page" | "api"): Response {
  if (res.status === 101) return res;
  const out = new Response(res.body, res);
  const origin = allowedOrigin(env, req);
  for (const [k, v] of Object.entries(BASE_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  if (!out.headers.has("Content-Security-Policy")) out.headers.set("Content-Security-Policy", kind === "page" ? pageCsp(origin, navScriptOrigin(env)) : API_CSP);
  if (kind === "api") {
    out.headers.append("Vary", "Origin");
    const allow = req.headers.get("Origin") === origin ? origin : shellCorsOrigin(env, req);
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
  const shell = shellCorsOrigin(env, req, req.headers.get("Access-Control-Request-Method") ?? "");
  if (shell)
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": shell,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, DELETE",
        "Access-Control-Allow-Headers": "content-type, accept",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      },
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
