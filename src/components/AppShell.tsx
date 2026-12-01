import { getDict } from "@/i18n/server";
import { L } from "./L";
import { LangSwitch } from "./LangSwitch";

type Tab = "servers" | "dm" | "games" | "discover" | "settings" | "admin" | null;

/** โครงหน้าแอป: หัว + เนื้อหา + เมนูล่าง (มือถือ 384px) */
export async function AppShell({
  title,
  back,
  tab,
  isAdmin,
  children,
  wide,
}: {
  title: string;
  back?: string;
  tab: Tab;
  isAdmin?: boolean;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { locale, t, u } = await getDict();
  const tabs: { key: Exclude<Tab, null>; href: string; label: string; icon: string }[] = [
    { key: "servers", href: "/home", label: u.navServers, icon: "🏠" },
    { key: "dm", href: "/dm", label: u.navDm, icon: "💬" },
    { key: "games", href: "/games", label: u.navGames, icon: "🎮" },
    { key: "discover", href: "/discover", label: u.navDiscover, icon: "🧭" },
    { key: "settings", href: "/settings", label: u.navSettings, icon: "⚙️" },
  ];
  if (isAdmin) tabs.push({ key: "admin", href: "/admin", label: u.navAdmin, icon: "🛡️" });
  return (
    <div className="app">
      <header className="app-top">
        {back ? <L href={back} className="back" aria-label="back">←</L> : <span className="brand-sm">{t.appName}</span>}
        <h1 className="app-title">{title}</h1>
        <LangSwitch locale={locale} label={t.language} />
      </header>
      <main className={wide ? "app-main wide" : "app-main"}>{children}</main>
      <nav className="tabbar" aria-label="main">
        {tabs.map((x) => (
          <L key={x.key} href={x.href} className={x.key === tab ? "tab on" : "tab"} aria-current={x.key === tab ? "page" : undefined}>
            <span aria-hidden>{x.icon}</span>
            <span>{x.label}</span>
          </L>
        ))}
      </nav>
    </div>
  );
}
