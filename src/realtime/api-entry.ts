/** Worker entry สำหรับ API + Durable Object (ใช้ใน test และเป็นแกนของ worker.ts) */
import { handleApi } from "@/server/router";
import { runScheduled } from "@/server/scheduled";
import { countRequest } from "@/server/usage";
import type { Env } from "@/server/env";

export { ChatRoom } from "./chat-room";
export { UserHub } from "./user-hub";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    countRequest(env, ctx);
    return (await handleApi(request, env)) ?? new Response("not found", { status: 404 });
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;
