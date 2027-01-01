import { cookies } from "next/headers";
import { getDict } from "@/i18n/server";
import { REVIEWER_FLAG_COOKIE } from "@/server/auth/reviewer-emails";
import { L } from "./L";
import { InstallIcon } from "./Install";
import { LangSwitch } from "./LangSwitch";
import { Logo } from "./Logo";
import { MainNav, type Tab } from "./MainNav";
import { CallSlot } from "./CallSlot";
import { BackLink } from "./BackLink";

import { TopTabs } from "./TopTabs";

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
  solid,
}: {
  title: string;
  /** หัวแบบกดได้ (เช่น แตะชื่อผู้ช่วยเพื่อเปลี่ยนชื่อ) — แทน title ในหัว แต่ title ยังใช้เป็นชื่อหน้า */
  titleNode?: React.ReactNode;
  /** ปุ่มเพิ่มที่หัว (เช่น วิดีโอคอลกับผู้ช่วย) */
  actions?: React.ReactNode;
  /** #glass-ui: หน้าที่ต้องทึบเสมอ (แอดมิน · ยินยอม) */
  solid?: boolean;
  back?: string;
  tab: Tab;
  isAdmin?: boolean;
  children: React.ReactNode;
  wide?: boolean;
  split?: React.ReactNode;
}) {
  const { locale, t, u } = await getDict();
  void isAdmin;
  // #reviewer-banner: แถบบางบอกว่าเป็นบัญชีผู้ตรวจ Google Play (ธงจาก cookie ตอนล็อกอินผู้ตรวจ · แสดงผลอย่างเดียว ไม่ใช่สิทธิ์)
  const reviewer = (await cookies()).get(REVIEWER_FLAG_COOKIE)?.value === "1";
  return (
    <div className={solid ? "app solid" : "app"}>
      <header className={back ? "app-top has-back" : "app-top"}>
        {/* data-arena-logo: โหมด Super Apps → nav.js ของ shell ผูกให้กลับหน้าหลัก app.aaiixz.com (#arena-nav-chat) · เว็บปกติ = /home เหมือนเดิม */}
        {back ? (
          <>
            <BackLink href={back} label={t.back} />
            <L href="/home" className="brand-sm wa-logo" data-arena-logo data-testid="arena-logo"><Logo size={32} /></L>
          </>
        ) : (
          <L href="/home" className="brand-sm" data-arena-logo data-testid="arena-logo"><Logo size={36} /></L>
        )}
        <h1 className={titleNode ? "app-title" : "app-title page-title"}>{titleNode ?? title}</h1>
        {actions}
        <InstallIcon u={u} />
        <LangSwitch locale={locale} label={t.language} />
      </header>
      {reviewer && <div className="reviewer-banner" role="note" data-testid="reviewer-banner">{u.reviewerBanner}</div>}
      {/* โหมด Super Apps: แถบล่างเป็นของ shell → ปุ่มเมนูหลักย้ายมาเป็นแท็บบน (เว็บปกติซ่อนไว้ ใช้แถบล่างเดิม) */}
      {!back && tab && <TopTabs u={u} tab={tab} />}
      <CallSlot />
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
