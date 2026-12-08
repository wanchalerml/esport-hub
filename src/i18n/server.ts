import { cookies, headers } from "next/headers";
import { defaultLocale, fromAcceptLanguage, isLocale, type Locale } from "./dict";
import { loadLocale } from "./load";

/** ภาษา: arena_lang (ตัวเลือกเดียวของทั้งแอป · มีเฉพาะบน app.aaiixz.com · สัญญา nav.js §7) → cookie lang (ตั้งจากตัวเลือก/โปรไฟล์ตอนล็อกอิน) → Accept-Language → ไทย */
export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  const a = jar.get("arena_lang")?.value;
  if (isLocale(a)) return a;
  const c = jar.get("lang")?.value;
  if (isLocale(c)) return c;
  return fromAcceptLanguage((await headers()).get("accept-language")) ?? defaultLocale;
}

export async function getDict() {
  const locale = await getLocale();
  return { locale, ...(await loadLocale(locale)) };
}
