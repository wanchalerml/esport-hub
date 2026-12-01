import { getDict } from "@/i18n/server";
import { L } from "./L";
import { InstallIcon } from "./Install";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";
import { Icon, type IconName } from "./Icon";

type Tab = "chats" | "friends" | "servers" | "games" | "settings" | null;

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
  // เมนูล่างแบบ WhatsApp (#esport-friends): 5 ปุ่ม · Discover อยู่ในหน้าเซิร์ฟเวอร์ · แอดมินอยู่ในตั้งค่า
  const tabs: { key: Exclude<Tab, null>; href: string; label: string; icon: IconName }[] = [
    { key: "chats", href: "/home", label: u.navChats, icon: "message-circle" },
    { key: "friends", href: "/friends", label: u.navFriends, icon: "users" },
    { key: "servers", href: "/servers", label: u.navServers, icon: "house" },
    { key: "games", href: "/games", label: u.navGames, icon: "gamepad-2" },
    { key: "settings", href: "/settings", label: u.navSettings, icon: "settings" },
  ];
  void isAdmin;
  return (
    <div className="app">
      <header className="app-top">
        {back ? <L href={back} className="back" aria-label={t.back} title={t.back}><Icon name="arrow-left" /></L> : <L href="/home" className="brand-sm"><Logo size={30} /></L>}
        <h1 className="app-title">{title}</h1>
        <InstallIcon u={u} />
        <LangSwitch locale={locale} label={t.language} />
      </header>
      <main className={wide ? "app-main wide" : "app-main"}>{children}</main>
      <nav className="tabbar" aria-label="main">
        {tabs.map((x) => (
          <L key={x.key} href={x.href} className={x.key === tab ? "tab on" : "tab"} aria-current={x.key === tab ? "page" : undefined}>
            <Icon name={x.icon} size={22} />
            <span>{x.label}</span>
          </L>
        ))}
      </nav>
    </div>
  );
}
