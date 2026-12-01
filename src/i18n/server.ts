import { cookies, headers } from "next/headers";
import { defaultLocale, fromAcceptLanguage, isLocale, type Locale } from "./dict";
import { loadLocale } from "./load";

/** ภาษา: cookie lang (ตั้งจากตัวเลือก/โปรไฟล์ตอนล็อกอิน) → Accept-Language → ไทย */
export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get("lang")?.value;
  if (isLocale(c)) return c;
  return fromAcceptLanguage((await headers()).get("accept-language")) ?? defaultLocale;
}

export async function getDict() {
  const locale = await getLocale();
  return { locale, ...(await loadLocale(locale)) };
}
