import { getDict } from "@/i18n/server";
import { iconUrl } from "@/lib/icon-version";
import { APP_NAME } from "@/lib/logo";

export const dynamic = "force-dynamic";

/** PWA manifest ตามภาษาของผู้ใช้ (#esport-i18n) */
export async function GET() {
  const { locale, t } = await getDict();
  const body = {
    name: t.appName,
    short_name: APP_NAME, // #brand-aaiixz-chat · id/start_url/scope ห้ามเปลี่ยน
    description: t.manifestDescription,
    lang: locale,
    // #arena-chat-same-origin: แอปอยู่ใต้ /chat · id คงค่าเดิม ("/home" = start_url เดิม) → เครื่องที่ติดตั้งไว้ยังเป็นแอปเดิม
    id: "/home",
    start_url: "/chat/home",
    scope: "/",
    display: "standalone",
    background_color: "#0A1020",
    theme_color: "#0A1020",
    // #arena-share-target: แชร์ลิงก์จากแอปอื่นเข้า Arena (Android/Chrome ที่ติดตั้ง PWA) → /share ตรวจ allowlist เอง
    // #android-share-fallback: รับภาพหน้าจอด้วย (POST multipart → service worker เก็บไว้ในเครื่อง → /share?inbox=) · คลิปวิดีโอรอแผนตัดสิน
    share_target: {
      action: "/chat/share-in",
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "media", accept: ["image/*"] }] },
    },
    icons: [
      { src: iconUrl("/chat/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      { src: iconUrl("/chat/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
      { src: iconUrl("/chat/icons/icon-512-maskable.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "private, max-age=3600", Vary: "Cookie, Accept-Language" },
  });
}
