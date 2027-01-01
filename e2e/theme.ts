import type { BrowserContext, Page } from "@playwright/test";

/** เปิดชุดสีมืดแบบที่ผู้ใช้เลือกจริง (#theme-toggle): cookie arena_theme=dark ก่อนหน้าโหลดทุกครั้ง · โหมดของเครื่องไม่มีผล */
export const darkTheme = (c: BrowserContext | Page) =>
  c.addInitScript(() => {
    if (location.protocol === "https:") document.cookie = "arena_theme=dark; Path=/; Secure; SameSite=Lax";
  });
