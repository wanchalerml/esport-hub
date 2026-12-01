import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
