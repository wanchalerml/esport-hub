/** Worker entry สำหรับ API + Durable Object (ใช้ใน test และเป็นแกนของ worker.ts) */
import { handleApi } from "@/server/router";
import { runScheduled } from "@/server/scheduled";
import { countRequest } from "@/server/usage";
import type { Env } from "@/server/env";
import { BASE_PATH, stripBase } from "@/lib/base-path";

export { ChatRoom } from "./chat-room";
export { UserHub } from "./user-hub";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    countRequest(env, ctx);
    // /chat/api/* · /chat/m/* (#arena-chat-same-origin) → router ใช้เส้นทางไม่มี /chat (เหมือน worker.ts)
    const u = new URL(request.url);
    const req = u.pathname.startsWith(`${BASE_PATH}/api/`) || u.pathname.startsWith(`${BASE_PATH}/m/`) ? new Request(new URL(stripBase(u.pathname) + u.search, u), request) : request;
    return (await handleApi(req, env)) ?? new Response("not found", { status: 404 });
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
