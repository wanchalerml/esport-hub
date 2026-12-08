/**
 * Worker หลัก (custom entry ของ @opennextjs/cloudflare)
 * /api/* → src/server/router.ts (API + WebSocket + R2) · อื่น ๆ → Next.js
 */
// @ts-expect-error: สร้างโดย `opennextjs-cloudflare build`
import { default as nextHandler } from "./.open-next/worker.js";
import { handleApi } from "./src/server/router";
import { withSecurity } from "./src/server/security";
import { countRequest } from "./src/server/usage";
import { runScheduled } from "./src/server/scheduled";
import type { Env } from "./src/server/env";
import { langFromQuery } from "./src/i18n/dict";
import { langCookie } from "./src/server/http";
import { serverTiming, takeCold, timeDb, type ReqStats } from "./src/server/timing";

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
    // ?lang=vi (ฯลฯ) บนหน้าเว็บ → ตั้ง cookie ภาษาแล้วพากลับ URL เดิม (#arena-lang-vi)
    if (request.method === "GET" && !new URL(request.url).pathname.startsWith("/api/")) {
      const q = langFromQuery(new URL(request.url));
      if (q) return new Response(null, { status: 302, headers: { Location: q.clean, "Set-Cookie": langCookie(q.locale), "Cache-Control": "no-store" } });
    }
    const api = await handleApi(request, env);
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
