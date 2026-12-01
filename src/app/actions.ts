"use server";
import { cookies } from "next/headers";
import { isLocale } from "@/i18n/dict";
import { pageCtx } from "@/lib/page-ctx";
import { setMyLocale } from "@/server/services/profiles";

/** สลับภาษา: cookie lang + บันทึกในโปรไฟล์ถ้าล็อกอินอยู่ — Server Action ของ Next ตรวจ Origin ให้แล้ว */
export async function setLanguage(formData: FormData) {
  const lang = String(formData.get("lang"));
  if (!isLocale(lang)) return;
  (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: true });
  const ctx = await pageCtx();
  if (ctx.userId) await setMyLocale(ctx, lang).catch(() => {});
}
