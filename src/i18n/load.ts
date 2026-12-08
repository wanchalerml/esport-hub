/** โหลดไฟล์แปลเฉพาะภาษาที่ใช้ (dynamic import → แยก chunk ต่อภาษา) */
import type { Dict, Locale } from "./dict";
import type { UI } from "./ui";

const LOADERS: Record<Locale, () => Promise<{ t: Dict; u: UI }>> = {
  th: () => import("./locales/th"),
  en: () => import("./locales/en"),
  "zh-Hans": () => import("./locales/zh-Hans"),
  ko: () => import("./locales/ko"),
  lo: () => import("./locales/lo"),
  vi: () => import("./locales/vi"),
};

export async function loadLocale(locale: Locale): Promise<{ t: Dict; u: UI }> {
  const m = await LOADERS[locale]();
  return { t: m.t, u: m.u };
}
