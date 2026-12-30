"use client";
import { chatReload } from "@/lib/chat-go";
import { useEffect } from "react";
import { setLanguage } from "@/app/actions";
import { isLocale } from "@/i18n/dict";
import { swWipe } from "@/lib/local-store";
import { HYDRATED_EVENT } from "@/lib/app-mode";

/**
 * ตัวเลือกภาษาบนหัว shell (#arena-top · สัญญา nav.js v2) → event "arena-lang" {detail:{lang}}
 * จัดการเองเหมือน LangSwitch (cookie + โปรไฟล์ · ล้างแคช SW) แล้วโหลดหน้าเดิมใหม่ · เว็บปกติไม่มี #arena-top = ไม่มี event
 * #arena-nav-296-fix: เดิม router.refresh() (อัปเดตแบบ soft) — ~5% ของรอบ React ไม่ commit ต้นไม้ใหม่ทั้งที่ cookie = en และ RSC ตอบ "lang":"en" แล้ว
 * (ไม่มี error · หน้าค้างภาษาเดิม) → รอ action ตั้ง cookie เสร็จ (สัญญาณจริง) แล้ว location.reload() · action พัง = ทางสำรองของ nav.js (?lang= → cookie ฝั่งเบราว์เซอร์)
 */
export function ArenaLangBridge() {
  useEffect(() => {
    // hydrate เสร็จ → สคริปต์ในหัว (appModeScript) โหลด nav.js ได้ (ไม่ชนการ hydrate)
    (window as unknown as { __arenaHydrated?: number }).__arenaHydrated = 1;
    window.dispatchEvent(new Event(HYDRATED_EVENT));
  }, []);
  useEffect(() => {
    const on = (e: Event) => {
      const lang = (e as CustomEvent<{ lang?: string }>).detail?.lang;
      if (!isLocale(lang)) return;
      e.preventDefault();
      const fd = new FormData();
      fd.set("lang", lang);
      void swWipe()
        .then(() => setLanguage(fd))
        .then(
          () => chatReload(),
          () => {
            const u = new URL(location.href);
            u.searchParams.set("lang", lang);
            location.href = u.toString();
          },
        );
    };
    document.addEventListener("arena-lang", on);
    return () => document.removeEventListener("arena-lang", on);
  }, []);
  return null;
}
