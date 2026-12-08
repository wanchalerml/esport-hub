"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { setLanguage } from "@/app/actions";
import { isLocale } from "@/i18n/dict";
import { swWipe } from "@/lib/local-store";
import { HYDRATED_EVENT } from "@/lib/app-mode";
import { releaseEarlyHide } from "@/lib/arena-nav-hide";

/**
 * ตัวเลือกภาษาบนหัว shell (#arena-top · สัญญา nav.js v2) → event "arena-lang" {detail:{lang}}
 * จัดการเองเหมือน LangSwitch (cookie + โปรไฟล์ · ล้างแคช SW) แล้วรีเฟรชหน้า โดยไม่ออกจากหน้าเดิม · เว็บปกติไม่มี #arena-top = ไม่มี event
 */
export function ArenaLangBridge() {
  const router = useRouter();
  useEffect(() => {
    // hydrate เสร็จ → สคริปต์ในหัว (appModeScript) โหลด nav.js ได้ (ไม่ชนการ hydrate)
    (window as unknown as { __arenaHydrated?: number }).__arenaHydrated = 1;
    window.dispatchEvent(new Event(HYDRATED_EVENT));
    // สคริปต์ในหัวซ่อนหัว/แถบ shell ไว้ก่อนในห้องแชท (กันกระโดด) → หน้านั้นไม่ได้ขอซ่อนจริง (เช่น เข้าห้องไม่ได้) = คืนให้
    const t = setTimeout(releaseEarlyHide, 0);
    return () => clearTimeout(t);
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
        .finally(() => router.refresh());
    };
    document.addEventListener("arena-lang", on);
    return () => document.removeEventListener("arena-lang", on);
  }, [router]);
  return null;
}
