/**
 * Worker หลัก (custom entry ของ @opennextjs/cloudflare)
 * /api/* → src/server/router.ts (API + WebSocket + R2) · อื่น ๆ → Next.js
 */
// @ts-expect-error: สร้างโดย `opennextjs-cloudflare build`
import { default as nextHandler } from "./.open-next/worker.js";
import { handleApi } from "./src/server/router";
import { runScheduled } from "./src/server/scheduled";
import type { Env } from "./src/server/env";

export { ChatRoom } from "./src/realtime/chat-room";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const api = await handleApi(request, env);
    const res = api ?? (await nextHandler.fetch(request, env, ctx));
    if (res.status === 101) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
