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
import { serverTiming, takeCold, timeDb, type ReqStats } from "./src/server/timing";

export { ChatRoom } from "./src/realtime/chat-room";
export { UserHub } from "./src/realtime/user-hub";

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
    const api = await handleApi(request, env);
    const res = api ?? withSecurity(await nextHandler.fetch(request, env, ctx), env, request, "page");
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res);
    out.headers.set("Server-Timing", serverTiming(st, performance.now() - t0, cold));
    return out;
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (env.D1_READONLY === "1") return; // ช่วงย้าย D1: ข้ามรอบนี้ (รอบหน้าทำต่อ)
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
