import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// เวอร์ชัน build (#esport-instant): service worker ลงทะเบียนตามค่านี้ → deploy ใหม่ = อัปเดตไม่ค้างเวอร์ชันเก่า
const BUILD_ID = (process.env.GITHUB_SHA ?? "").slice(0, 12) || `local-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  experimental: {
    // สลับแท็บไม่โหลดใหม่ (#esport-instant): หน้าที่เคยเปิดเก็บใน router ของเครื่อง 60 วิ (แสดงทันที) ·
    // ข้อมูลใหม่มาทาง realtime/refresh อยู่แล้ว · prefetch เต็มหน้าเก็บ 5 นาที
    staleTimes: { dynamic: 60, static: 300 },
  },
  // #arena-chat-same-origin: แชทอยู่ใต้ /chat ทั้ง app.aaiixz.com/chat/* และ arena.aaiixz.com/chat/* (src/lib/base-path.ts)
  basePath: "/chat",
  poweredByHeader: false,
  // #chat-simple: หน้าเซิร์ฟเวอร์และเกมปิดแล้ว → ลิงก์/ที่คั่นหน้าเก่าไปหน้าแชท (ไม่ถาวร = เปิดกลับได้)
  redirects: async () => [
    ...["/servers", "/discover", "/games", "/g/:path*"].map((source) => ({ source, destination: "/home", permanent: false })),
    { source: "/settings/games", destination: "/settings", permanent: false },
  ],
  // หัว sw.js (no-cache + Service-Worker-Allowed) อยู่ใน .open-next/assets/_headers (scripts/assets-base.mjs) — ไฟล์ static ไม่ผ่าน Next
};

export default nextConfig;

// ให้ `next dev` ใช้ binding (D1/DO/R2) ของ wrangler ในเครื่อง — เฉพาะตอน dev (ตอน build ไม่ต้องเปิด state ในเครื่อง)
if (process.env.NODE_ENV === "development") initOpenNextCloudflareForDev();
