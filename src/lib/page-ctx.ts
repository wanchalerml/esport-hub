import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies } from "next/headers";
import { readSessionChecked } from "@/server/auth/reviewer-login";
import { SESSION_COOKIE } from "@/server/auth/session";
import { makeCtx, type Ctx } from "@/server/ctx";
import type { Env } from "@/server/env";

/** ctx สำหรับ Server Component: อ่าน session จาก cookie แล้วเรียก services (ห้าม query D1 ตรงในหน้า) */
export async function pageCtx(): Promise<Ctx> {
  const { env } = await getCloudflareContext({ async: true });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const e = env as unknown as Env;
  const s = await readSessionChecked(e, token);
  return makeCtx(e, s?.userId ?? null);
}

/** หน้าที่ต้องล็อกอิน + ใช้งานได้เต็ม: พาไป login / onboarding / หน้ารอยืนยันตามสถานะ */
export async function requirePage(next: string) {
  const { redirect } = await import("next/navigation");
  const { getMyProfile } = await import("@/server/services/profiles");
  const ctx = await pageCtx();
  if (!ctx.userId) redirect(`/login?next=${encodeURIComponent(next)}`);
  const me = await getMyProfile(ctx);
  if (me.account_status === "onboarding") redirect(`/onboarding?next=${encodeURIComponent(next)}`);
  if (me.account_status !== "active") redirect("/consent");
  return { ctx, me };
}
