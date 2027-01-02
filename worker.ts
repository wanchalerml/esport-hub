/**
 * Worker หลัก (custom entry ของ @opennextjs/cloudflare)
 * /chat/api/* (และ /api/* เดิม) → src/server/router.ts (API + WebSocket + R2) · /chat/* อื่น ๆ → Next.js (basePath /chat)
 * #arena-chat-same-origin: app.aaiixz.com/chat/* ส่งมาที่นี่ (รากของ app.aaiixz.com เป็นของ shell)
 * arena.aaiixz.com + chat.aaiixz.com (#chat-domain · Worker ตัวเดียวกัน) รากเดิม: หน้า → 308 ไป /chat/... (ลิงก์/บุ๊กมาร์ก/แอปที่ติดตั้งไว้ยังใช้ได้) · /api/* เดิมยังตอบ (OAuth callback/ภายนอก)
 */
// @ts-expect-error: สร้างโดย `opennextjs-cloudflare build`
import { default as nextHandler } from "./.open-next/worker.js";
import { handleApi } from "./src/server/router";
import { withBaseHeaders, withSecurity } from "./src/server/security";
import { countRequest } from "./src/server/usage";
import { runScheduled } from "./src/server/scheduled";
import type { Env } from "./src/server/env";
import { langFromQuery } from "./src/i18n/dict";
import { langCookie } from "./src/server/http";
import { shellOrigin } from "./src/server/auth/sso";
import { inviteRedirect } from "./src/lib/friend-link";
import { ASSETLINKS_PATH, assetLinks } from "./src/lib/assetlinks";
import { serverTiming, takeCold, timeDb, type ReqStats } from "./src/server/timing";
import { BASE_PATH, stripBase } from "./src/lib/base-path";

export { ChatRoom } from "./src/realtime/chat-room";
export { UserHub } from "./src/realtime/user-hub";

/**
 * ป้ายผู้ใช้สำหรับ service worker (#esport-instant): hash ของ session + ภาษา (ไม่ใช่ข้อมูลส่วนตัว อ่านย้อนไม่ได้)
 * ใส่เฉพาะหน้า HTML ที่โหลดสำเร็จ → SW แยก cache ตามผู้ใช้ · เปลี่ยนผู้ใช้/ภาษา = ล้างของเก่า · ไม่มี session = ไม่ cache
 */
async function tagUser(req: Request, res: Response) {
  if (res.status !== 200 || !(res.headers.get("content-type") ?? "").includes("text/html")) return;
  const cookie = req.headers.get("cookie") ?? "";
  const sid = /(?:^|;\s*)__Host-eh_sid=([^;]+)/.exec(cookie)?.[1];
  if (!sid) return;
  const lang = /(?:^|;\s*)lang=([^;]+)/.exec(cookie)?.[1] ?? "";
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`arena-sw|${sid}|${lang}`)));
  res.headers.set("x-arena-u", [...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  res.headers.append("Vary", "Cookie");
}

/**
 * #arena-nav-chat: โหมด Super Apps อยู่ใน sessionStorage ของแท็บ → redirect ฝั่ง server (ยังไม่ล็อกอิน → /login?next=)
 * ต้องพก ?app=superapp ไปด้วย ไม่งั้นแท็บใหม่ที่เปิด /home?app=superapp ตรง ๆ จะหลุดโหมดและเห็นหน้าล็อกอินของเว็บ (แทน SSO ของ shell)
 */
function keepAppMode(req: Request, res: Response): Response {
  if (res.status < 300 || res.status >= 400 || new URL(req.url).searchParams.get("app") !== "superapp") return res;
  const loc = res.headers.get("Location");
  if (!loc) return res;
  const to = new URL(loc, req.url);
  if (to.origin !== new URL(req.url).origin || to.searchParams.has("app")) return res;
  to.searchParams.set("app", "superapp");
  const out = new Response(res.body, res);
  out.headers.set("Location", to.pathname + to.search);
  return out;
}

/**
 * #login-307 (แผน v47): หน้าที่มี loading.tsx + requirePage — ไม่มี cookie session เลย → 307 ไป /login ก่อนเริ่ม stream
 * (เดิม loading.tsx stream ไปก่อน → 200 + meta refresh/NEXT_REDIRECT = เห็นหน้าโหลดแวบ และ SW ไม่รู้ว่า session หมด)
 * ทำที่ worker (ไม่ใช่ middleware ของ Next): ไม่มี middleware อยู่เดิม · worker มี stripBase/keepAppMode/withBaseHeaders อยู่แล้ว
 * · ไม่ต้องบูท Next ทั้งก้อนเพื่อตอบ redirect · ไม่เพิ่มงานให้ทุกคำขอของ Next
 * ดูแค่ "มี cookie ไหม" — ห้ามใช้อนุญาตใคร · มี cookie (จริง/ปลอม/หมดอายุ) = ส่งต่อให้ requirePage() ตรวจจริงเหมือนเดิม
 * ข้าม: POST ฯลฯ · คำขอ RSC/prefetch ของ router (Next จัดการ redirect ใน payload เอง)
 */
const LOGIN_GATED = /^\/(home|timeline(\/new)?|friends(\/[^/]+)?|settings(\/[^/]+)?|c\/[^/]+)\/?$/;
function loginGate(req: Request, url: URL): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (req.headers.has("RSC") || req.headers.has("Next-Router-Prefetch") || url.searchParams.has("_rsc")) return null;
  const p = stripBase(url.pathname);
  if (p === url.pathname || !LOGIN_GATED.test(p)) return null;
  if (/(?:^|;\s*)__Host-eh_sid=[^;]+/.test(req.headers.get("cookie") ?? "")) return null;
  // next = เส้นทางใต้ /chat + query เดิม (เช่น ?answer= ของสายเข้า) · login ตรวจด้วย safeNext() เหมือนเดิม
  return new Response(null, { status: 307, headers: { Location: `${BASE_PATH}/login?next=${encodeURIComponent(p + url.search)}`, "Cache-Control": "no-store" } });
}

export default {
  async fetch(request: Request, rawEnv: Env, ctx: ExecutionContext): Promise<Response> {
    const t0 = performance.now();
    const cold = takeCold();
    if (rawEnv.PERF_SQL === "1") (globalThis as { __PERF_SQL?: boolean }).__PERF_SQL = true;
    if (rawEnv.PERF_SQL === "1") console.log("[req]", new URL(request.url).pathname);
    // Server-Timing (#esport-speed): นับเวลา D1 ต่อคำขอ
    const st: ReqStats = { d1: 0, d1Ms: 0, reads: new Map(), readonly: rawEnv.D1_READONLY === "1" };
    const env: Env = { ...rawEnv, DB: timeDb(rawEnv.DB, st) };
    countRequest(env, ctx);
    const url0 = new URL(request.url);
    const p0 = url0.pathname;
    const underBase = p0 === BASE_PATH || p0.startsWith(`${BASE_PATH}/`);
    // #invite-to-superapp: ลิงก์เพิ่มเพื่อนเก่า (arena.aaiixz.com/chat/f/… · /f/…) → Super Apps (FRIEND_LINK_ORIGIN) · พา query เดิมไปด้วย
    if (request.method === "GET" || request.method === "HEAD") {
      const inv = inviteRedirect(url0, env);
      if (inv) return withBaseHeaders(new Response(null, { status: 302, headers: { Location: inv, "Cache-Control": "no-store" } }));
    }
    if (!underBase) {
      // #chat-domain: App Links ของแอป Android — ตอบตรง ๆ ก่อนกฎ 308 (Google/Android ไม่ตาม redirect)
      if (p0 === ASSETLINKS_PATH && (request.method === "GET" || request.method === "HEAD")) {
        const res = withBaseHeaders(assetLinks(env.ANDROID_CERT_SHA256) ?? new Response("not found", { status: 404 }));
        return request.method === "HEAD" ? new Response(null, res) : res;
      }
      // รากเดิม (arena/chat.aaiixz.com — app.aaiixz.com ส่งมาเฉพาะ /chat*)
      if (p0.startsWith("/api/") || p0.startsWith("/m/")) {
        if (env.ROOT_API === "0") return withBaseHeaders(new Response("not found", { status: 404 })); // E2E: จับ URL ที่ลืมใส่ /chat
      } else if (request.method === "GET" || request.method === "HEAD") {
        return withBaseHeaders(new Response(null, { status: 308, headers: { Location: BASE_PATH + (p0 === "/" ? "" : p0) + url0.search, "Cache-Control": "no-store" } }));
      } else return withBaseHeaders(new Response("not found", { status: 404 }));
    }
    // router ของ API ใช้เส้นทางแบบไม่มี /chat (/api/...) — WebSocket/body ส่งต่อเหมือนเดิม
    const apiReq = p0.startsWith(`${BASE_PATH}/api/`) || p0.startsWith(`${BASE_PATH}/m/`) ? new Request(new URL(stripBase(p0) + url0.search, url0), request) : request;
    // ?lang=vi (ฯลฯ) บนหน้าเว็บ → ตั้ง cookie ภาษาแล้วพากลับ URL เดิม (#arena-lang-vi)
    if (request.method === "GET" && !/^\/(api|m)\//.test(stripBase(p0))) {
      const q = langFromQuery(new URL(request.url));
      if (q) return withBaseHeaders(new Response(null, { status: 302, headers: { Location: q.clean, "Set-Cookie": langCookie(q.locale, url0.origin === shellOrigin(env)), "Cache-Control": "no-store" } }));
    }
    const gate = loginGate(request, url0);
    if (gate) return withBaseHeaders(keepAppMode(request, gate)); // ?app=superapp → /login?…&app=superapp (SSO ของ shell เหมือนเดิม)
    const api = await handleApi(apiReq, env);
    const res = api ?? withSecurity(keepAppMode(request, await nextHandler.fetch(request, env, ctx)), env, request, "page");
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res);
    await tagUser(request, out);
    out.headers.set("Server-Timing", serverTiming(st, performance.now() - t0, cold));
    return out;
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (env.D1_READONLY === "1") return; // ช่วงย้าย D1: ข้ามรอบนี้ (รอบหน้าทำต่อ)
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
