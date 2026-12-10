import { getDict } from "@/i18n/server";
import { L } from "./L";
import { InstallIcon } from "./Install";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";
import { MainNav, type Tab } from "./MainNav";
import { BackLink } from "./BackLink";

import { TopTabs, isTop } from "./TopTabs";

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
  titleClassName,
  actions,
}: {
  title: string;
  /** หัวแบบกดได้ (เช่น แตะชื่อผู้ช่วยเพื่อเปลี่ยนชื่อ) — แทน title ในหัว แต่ title ยังใช้เป็นชื่อหน้า */
  titleNode?: React.ReactNode;
  /** #room-header-fit: หัวแบบห้องแชท (ห้อง AI) */
  titleClassName?: string;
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
      <header className={`${back ? "app-top has-back" : "app-top"}${titleClassName?.includes("room-head") ? " room-top" : ""}`}>
        {/* data-arena-logo: โหมด Super Apps → nav.js ของ shell ผูกให้กลับหน้าหลัก app.aaiixz.com (#arena-nav-chat) · เว็บปกติ = /home เหมือนเดิม */}
        {back ? (
          <>
            <BackLink href={back} label={t.back} />
            <L href="/home" className="brand-sm wa-logo" data-arena-logo data-testid="arena-logo"><Logo size={28} /></L>
          </>
        ) : (
          <L href="/home" className="brand-sm" data-arena-logo data-testid="arena-logo"><Logo size={30} /></L>
        )}
        <h1 className={titleClassName ? `app-title ${titleClassName}` : "app-title"}>{titleNode ?? title}</h1>
        {actions}
        {/* หัวแบบห้องแชท (ห้อง AI · #room-header-fit) = เหมือนห้องคน: ไม่มีปุ่มภาษา/ติดตั้ง (อยู่หน้าแรก/ตั้งค่า) */}
        {!titleClassName?.includes("room-head") && <InstallIcon u={u} />}
        {!titleClassName?.includes("room-head") && <LangSwitch locale={locale} label={t.language} />}
      </header>
      {/* โหมด Super Apps: แถบล่างเป็นของ shell → แชท · เพื่อน · ตั้งค่า ย้ายมาเป็นแท็บบน (เว็บปกติซ่อนไว้ ใช้แถบล่างเดิม) */}
      {!back && isTop(tab) && <TopTabs u={u} tab={tab} />}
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
