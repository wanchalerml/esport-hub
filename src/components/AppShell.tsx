import { getDict } from "@/i18n/server";
import { L } from "./L";
import { InstallIcon } from "./Install";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";
import { MainNav, type Tab } from "./MainNav";
import { BackLink } from "./BackLink";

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
        {back ? <BackLink href={back} label={t.back} /> : <L href="/home" className="brand-sm"><Logo size={30} /></L>}
        <h1 className="app-title">{titleNode ?? title}</h1>
        {actions}
        <InstallIcon u={u} />
        <LangSwitch locale={locale} label={t.language} />
      </header>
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
