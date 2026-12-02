"use client";
import { useRef } from "react";
import { setLanguage } from "@/app/actions";
import { LOCALE_NAMES, locales, type Locale } from "@/i18n/dict";
import { swWipe } from "@/lib/local-store";

/** เลือกภาษา 5 ภาษา (cookie + โปรไฟล์ถ้าล็อกอินอยู่) — ใช้ใน header ทุกหน้า รวม login/onboarding และ /settings */
export function LangSwitch({ locale, label, wide }: { locale: Locale; label: string; wide?: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={setLanguage} className={wide ? "lang lang-wide" : "lang"}>
      <select name="lang" defaultValue={locale} aria-label={label} onChange={() => void swWipe().finally(() => form.current?.requestSubmit())}>
        {locales.map((l) => (
          <option key={l} value={l} lang={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <noscript>
        <button>OK</button>
      </noscript>
    </form>
  );
}
