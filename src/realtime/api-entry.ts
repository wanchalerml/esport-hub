/** Worker entry สำหรับ API + Durable Object (ใช้ใน test และเป็นแกนของ worker.ts) */
import { handleApi } from "@/server/router";
import type { Env } from "@/server/env";

export { ChatRoom } from "./chat-room";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return (await handleApi(request, env)) ?? new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
