"use server";
import { cookies, headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { navConfig } from "@/lib/shell-nav";
import { isLocale } from "@/i18n/dict";
import { pageCtx } from "@/lib/page-ctx";
import { setMyLocale } from "@/server/services/profiles";

/** สลับภาษา: cookie lang + บันทึกในโปรไฟล์ถ้าล็อกอินอยู่ — Server Action ของ Next ตรวจ Origin ให้แล้ว */
export async function setLanguage(formData: FormData) {
  const lang = String(formData.get("lang"));
  if (!isLocale(lang)) return;
  const jar = await cookies();
  const opt = { maxAge: 60 * 60 * 24 * 365, sameSite: "lax" as const, secure: true };
  // บน app.aaiixz.com (มี arena_lang ของแอป): ตัวเลือกเดียวของทั้งแอป → ตั้ง arena_lang ด้วย · lang ของแชทอยู่ใต้ /chat (สัญญา nav.js §7)
  if (jar.get("arena_lang") || (await onShellHost())) {
    jar.set("arena_lang", lang, { ...opt, path: "/" });
    jar.set("lang", lang, { ...opt, path: "/chat" });
  } else jar.set("lang", lang, { ...opt, path: "/" });
  const ctx = await pageCtx();
  if (ctx.userId) await setMyLocale(ctx, lang).catch(() => {});
}

async function onShellHost(): Promise<boolean> {
  const host = (await headers()).get("host");
  const { env } = await getCloudflareContext({ async: true });
  return !!host && host === new URL(navConfig(env as unknown as Record<string, string>).shell).host;
}
