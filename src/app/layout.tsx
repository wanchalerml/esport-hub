import type { Metadata, Viewport } from "next";
import { iconUrl } from "@/lib/icon-version";
import { NavTracker } from "@/components/BackLink";
import { LiveBar } from "@/components/LiveBar";
import { CallHost } from "@/components/CallHost";
import { ArenaBack } from "@/components/ArenaBack";
import { RegisterSW } from "@/components/RegisterSW";
import { InAppBanner } from "@/components/InAppBanner";
import { IconRefreshHint } from "@/components/IconRefreshHint";
import { ClientErrorReporter } from "@/components/ClientErrorReporter";
import { ArenaLangBridge } from "@/components/ArenaLangBridge";
import { AgeGate } from "@/components/AgeGate";
import { OPEN_EXTERNAL_SCRIPT } from "@/lib/in-app";
import { appModeScript } from "@/lib/app-mode";
import { navConfig } from "@/lib/shell-nav";
import { getDict, getLocale } from "@/i18n/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { cookies, headers } from "next/headers";
import { asLook, asTheme, htmlLook, LOOK_COOKIE, LOOK_SCRIPT, THEME_COOKIE } from "@/lib/look";
import { TEXT_SIZE_SCRIPT } from "@/lib/text-size";
import { isArenaApp } from "@/lib/arena-app";
import { APP_NAME } from "@/lib/logo";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  // #arena-chat-same-origin: บน app.aaiixz.com/chat ใช้ manifest/ไอคอนแอปของ shell (แอปเดียวกัน) ไม่ประกาศ manifest ของแชทซ้อน
  const { env } = await getCloudflareContext({ async: true });
  const host = (await headers()).get("host");
  const onShell = !!host && host === new URL(navConfig(env as unknown as Record<string, string>).shell).host;
  return { ...metadata, ...(onShell ? { manifest: null } : {}), description: `${t.appName} — ${t.manifestDescription}` };
}

const metadata: Metadata = {
  metadataBase: new URL("https://arena.aaiixz.com"),
  title: APP_NAME,
  applicationName: APP_NAME,
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
  icons: {
    icon: [
      { url: iconUrl("/chat/favicon.ico"), sizes: "16x16 32x32 48x48" },
      { url: iconUrl("/chat/icons/arena-icon.svg"), type: "image/svg+xml" },
      { url: iconUrl("/chat/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
    ],
    apple: { url: iconUrl("/chat/icons/apple-touch-icon.png"), sizes: "180x180" },
  },
  // รูปตอนแชร์ลิงก์ (#chat-logo): Social/aaiixz-og 1200×630 ของชุดแบรนด์ · ทุกไอคอนต่อ ?v= (เปลี่ยนโลโก้ = URL ใหม่)
  openGraph: { title: APP_NAME, siteName: APP_NAME, images: [{ url: iconUrl("/chat/icons/og.png"), width: 1200, height: 630, alt: APP_NAME }] },
  twitter: { card: "summary_large_image", images: [iconUrl("/chat/icons/og.png")] },
  // ยังเป็นช่วงทดสอบ: ไม่ให้ search engine เก็บ
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  // theme-color ไม่อยู่ที่นี่: LOOK_SCRIPT สร้างตามสีที่ผู้ใช้เลือก (React จับคู่ meta ด้วยค่า — แก้ค่าทีหลังจะได้ meta ซ้ำ)
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // คีย์บอร์ดมือถือย่อพื้นที่แทนการทับ (Chrome Android) · iOS ใช้ visualViewport ในหน้าแชท
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  // ช่วงย้ายฐานข้อมูล (#esport-d1-apac): แจ้งทุกหน้าว่าอ่าน/แชทได้ แต่บันทึกบางอย่างไม่ได้ชั่วคราว
  const { env } = await getCloudflareContext({ async: true });
  const env0 = env as unknown as { D1_READONLY?: string; LIVE_LOCATION_ENABLED?: string };
  const maintenance = env0.D1_READONLY === "1";
  const { u, t } = await getDict();
  const inApp = isArenaApp((await headers()).get("user-agent"));
  const jar = await cookies();
  return (
    <html lang={locale} suppressHydrationWarning {...htmlLook(asTheme(jar.get(THEME_COOKIE)?.value), asLook(jar.get(LOOK_COOKIE)?.value))} data-arena-app={inApp ? "1" : undefined}>
      <head>
        {/* #theme-toggle · #glass-ui: สีและพื้นผิวที่ผู้ใช้เลือก ก่อนวาดหน้า */}
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
        {/* #text-size-web: ขนาดตัวหนังสือที่เลือกไว้ในเครื่องนี้ ก่อนวาดหน้า */}
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_SCRIPT }} />
        {/* #tokens-css: สีกลางของ Arena (--arena-*) จาก shell · globals.css ใช้ var(--arena-x, ค่าเดิม) → ไฟล์โหลดไม่ขึ้น = หน้าตาเท่าเดิม */}
        <link rel="stylesheet" href={navConfig(env as unknown as Record<string, string>).tokensCss} />
        {/* #esport-open-external: เปิดจากแอปแชท (Messenger/LINE/FB ฯลฯ) → พาออกไปเบราว์เซอร์หลักก่อนหน้าโหลด */}
        <script dangerouslySetInnerHTML={{ __html: OPEN_EXTERNAL_SCRIPT }} />
        {/* #arena-wa-mode: ?app=superapp → html.wa-mode (ธีม Arena + แชทแบบ WhatsApp) */}
        <script dangerouslySetInnerHTML={{ __html: appModeScript(navConfig(env as unknown as Record<string, string>)) }} />
      </head>
      <body>
        {maintenance && (
          <div className="maint-banner" role="status">
            {u.maintenanceBanner}
          </div>
        )}
        <CallHost />
        {env0.LIVE_LOCATION_ENABLED === "1" && <LiveBar l={u.live} />}
        {children}
        <RegisterSW newVersion={u.newVersion} reloadNow={u.reloadNow} />
        <NavTracker />
        <ArenaBack />
        <InAppBanner l={u.inApp} />
        <IconRefreshHint l={u.iconHint} />
        <ClientErrorReporter />
        <ArenaLangBridge />
        <AgeGate
          l={{ title: u.ageAskTitle, body: u.ageAskBody, label: t.birthDate, save: u.ageAskSave, cancel: u.ageAskCancel, errors: t.errors as Record<string, string>, generic: t.errors.generic }}
        />
      </body>
    </html>
  );
}
