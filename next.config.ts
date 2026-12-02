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
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;

// ให้ `next dev` ใช้ binding (D1/DO/R2) ของ wrangler ในเครื่อง — เฉพาะตอน dev (ตอน build ไม่ต้องเปิด state ในเครื่อง)
if (process.env.NODE_ENV === "development") initOpenNextCloudflareForDev();
