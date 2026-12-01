import { L as Link } from "@/components/L";
import { getDict } from "@/i18n/server";
import { LangSwitch } from "./LangSwitch";

export async function Header() {
  const { locale, t } = await getDict();
  return (
    <header className="top">
      <Link href="/" className="brand" style={{ color: "inherit", textDecoration: "none" }}>
        {t.appName} <span className="pill">{t.testing}</span>
      </Link>
      <LangSwitch locale={locale} label={t.language} />
    </header>
  );
}
