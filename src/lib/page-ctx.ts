import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies } from "next/headers";
import { SESSION_COOKIE, readSession } from "@/server/auth/session";
import { makeCtx, type Ctx } from "@/server/ctx";
import type { Env } from "@/server/env";

/** ctx สำหรับ Server Component: อ่าน session จาก cookie แล้วเรียก services (ห้าม query D1 ตรงในหน้า) */
export async function pageCtx(): Promise<Ctx> {
  const { env } = await getCloudflareContext({ async: true });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const e = env as unknown as Env;
  const s = await readSession(e.DB, token);
  return makeCtx(e, s?.userId ?? null);
}
