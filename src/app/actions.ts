"use server";
import { cookies } from "next/headers";
import { locales } from "@/i18n/dict";

/** สลับภาษา (cookie lang) — Server Action ของ Next ตรวจ Origin ให้แล้ว */
export async function setLanguage(formData: FormData) {
  const lang = String(formData.get("lang"));
  if ((locales as readonly string[]).includes(lang)) {
    (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
}
