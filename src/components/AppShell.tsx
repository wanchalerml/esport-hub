import { getDict } from "@/i18n/server";
import { L } from "./L";
import { InstallIcon } from "./Install";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";
import { MainNav, type Tab } from "./MainNav";
import { BackLink } from "./BackLink";
import { TabLink } from "./TabLink";
import { Icon } from "./Icon";

const TOP_TABS = ["chats", "friends", "settings"] as const;
type TopTab = (typeof TOP_TABS)[number];
const isTop = (t: Tab): t is TopTab => !!t && (TOP_TABS as readonly string[]).includes(t);
const TOP_HREF: Record<TopTab, string> = { chats: "/home", friends: "/friends", settings: "/settings" };
const TOP_ICON = { chats: "message-circle", friends: "users", settings: "settings" } as const;

/** โครงหน้าแอป: หัว + เนื้อหา + เมนูหลัก · มือถือ = เมนูล่าง · คอม ≥1024 = แถบซ้าย · split = รายการ + แผงขวา (≥768) */
export async function AppShell({
  title,
  back,
  tab,
  isAdmin,
  children,
  wide,
  split,
  titleNode,
  actions,
}: {
  title: string;
  /** หัวแบบกดได้ (เช่น แตะชื่อผู้ช่วยเพื่อเปลี่ยนชื่อ) — แทน title ในหัว แต่ title ยังใช้เป็นชื่อหน้า */
  titleNode?: React.ReactNode;
  /** ปุ่มเพิ่มที่หัว (เช่น วิดีโอคอลกับผู้ช่วย) */
  actions?: React.ReactNode;
  back?: string;
  tab: Tab;
  isAdmin?: boolean;
  children: React.ReactNode;
  wide?: boolean;
  split?: React.ReactNode;
}) {
  const { locale, t, u } = await getDict();
  void isAdmin;
  return (
    <div className="app">
      <header className="app-top">
        {/* data-arena-logo: โหมด Super Apps → nav.js ของ shell ผูกให้กลับหน้าหลัก app.aaiixz.com (#arena-nav-chat) · เว็บปกติ = /home เหมือนเดิม */}
        {back ? (
          <>
            <BackLink href={back} label={t.back} />
            <L href="/home" className="brand-sm wa-logo" data-arena-logo data-testid="arena-logo"><Logo size={28} /></L>
          </>
        ) : (
          <L href="/home" className="brand-sm" data-arena-logo data-testid="arena-logo"><Logo size={30} /></L>
        )}
        <h1 className="app-title">{titleNode ?? title}</h1>
        {actions}
        <InstallIcon u={u} />
        <LangSwitch locale={locale} label={t.language} />
      </header>
      {/* โหมด Super Apps: แถบล่างเป็นของ shell → แชท · เพื่อน · ตั้งค่า ย้ายมาเป็นแท็บบน (เว็บปกติซ่อนไว้ ใช้แถบล่างเดิม) */}
      {!back && isTop(tab) && (
        <nav className="wa-toptabs" aria-label={u.chatSections} data-testid="wa-toptabs">
          {TOP_TABS.map((k) => (
            <TabLink key={k} href={TOP_HREF[k]} className={k === tab ? "wa-toptab on" : "wa-toptab"} current={k === tab}>
              <Icon name={TOP_ICON[k]} size={18} />
              <span>{k === "chats" ? u.navChats : k === "friends" ? u.navFriends : u.navSettings}</span>
            </TabLink>
          ))}
        </nav>
      )}
      {split ? (
        <div className="split">
          <main className="app-main split-list">{children}</main>
          <section className="split-empty" aria-hidden>{split}</section>
        </div>
      ) : (
        <main className={wide ? "app-main wide" : "app-main"}>{children}</main>
      )}
      <MainNav u={u} tab={tab} />
    </div>
  );
}
