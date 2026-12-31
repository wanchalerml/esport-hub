import type { BrowserContext, Page } from "@playwright/test";

/** #chat-light: เปิดชุดสีมืดด้วย html[data-arena-theme="dark"] (ตอนนี้ไม่มีปุ่มให้ผู้ใช้ · โหมดของเครื่องไม่มีผลแล้ว) ก่อนหน้าโหลดทุกครั้ง */
export const darkTheme = (c: BrowserContext | Page) =>
  c.addInitScript(() => {
    const set = () => document.documentElement?.setAttribute("data-arena-theme", "dark");
    set();
    new MutationObserver(set).observe(document, { childList: true });
  });
