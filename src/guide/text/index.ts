import type { Locale } from "@/i18n/dict";
import type { GuideText } from "../topics";

const LOADERS: Record<Locale, () => Promise<{ guide: GuideText }>> = {
  th: () => import("./th"),
  en: () => import("./en"),
  "zh-Hans": () => import("./zh-Hans"),
  ko: () => import("./ko"),
  lo: () => import("./lo"),
  vi: () => import("./vi"),
};

export async function loadGuide(locale: Locale): Promise<GuideText> {
  return (await LOADERS[locale]()).guide;
}
