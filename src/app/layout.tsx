import type { Metadata, Viewport } from "next";
import { RegisterSW } from "@/components/RegisterSW";
import { getDict, getLocale } from "@/i18n/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDict();
  return { ...metadata, description: `${t.appName} — ${t.manifestDescription}` };
}

const metadata: Metadata = {
  title: "AaiixZ Arena",
  applicationName: "AaiixZ Arena",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "AaiixZ Arena", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  // ยังเป็นช่วงทดสอบ: ไม่ให้ search engine เก็บ
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#6d4aff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
