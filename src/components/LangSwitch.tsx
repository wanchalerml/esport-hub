import { setLanguage } from "@/app/actions";
import type { Locale } from "@/i18n/dict";

export function LangSwitch({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={setLanguage} className="lang" aria-label={label}>
      <button name="lang" value="th" aria-pressed={locale === "th"}>TH</button>
      <button name="lang" value="en" aria-pressed={locale === "en"}>EN</button>
    </form>
  );
}
