import { L as Link } from "@/components/L";
import { getDict } from "@/i18n/server";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";

export async function Header() {
  const { locale, t } = await getDict();
  return (
    <header className="top">
      <Link href="/" className="brand" style={{ color: "inherit", textDecoration: "none" }}>
        <Logo size={32} /> <span className="brand-name" aria-hidden>{t.appName}</span> <span className="pill">{t.testing}</span>
      </Link>
      <LangSwitch locale={locale} label={t.language} />
    </header>
  );
}
