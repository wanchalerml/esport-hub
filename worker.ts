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

export { ChatRoom } from "./src/realtime/chat-room";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    countRequest(env, ctx);
    const api = await handleApi(request, env);
    if (api) return api;
    return withSecurity(await nextHandler.fetch(request, env, ctx), env, request, "page");
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
