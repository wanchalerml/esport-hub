import { cookies, headers } from "next/headers";
import { defaultLocale, dictionaries, locales, type Locale } from "./dict";
import { uiDict } from "./ui";

export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get("lang")?.value;
  if (c && (locales as readonly string[]).includes(c)) return c as Locale;
  const al = (await headers()).get("accept-language") ?? "";
  return al.toLowerCase().startsWith("en") ? "en" : defaultLocale;
}

export async function getDict() {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale], u: uiDict[locale] };
}
