"use client";
import { useEffect, useState } from "react";
import { useBadge } from "@/lib/use-hub";

export const BADGE_KEY = "app-badge";
export const badgeEnabled = () => {
  try {
    return localStorage.getItem(BADGE_KEY) !== "0";
  } catch {
    return true;
  }
};

/**
 * ตัวเลขยังไม่อ่านบนไอคอนแอป + ชื่อแท็บ (#esport-app-badge)
 * - Badging API (Chrome/Edge คอม · PWA ที่ติดตั้ง Android/Windows/Mac · iOS 16.4+ PWA) · ไม่รองรับ = ไม่ทำอะไร
 * - บอก service worker ค่าล่าสุด (push ตอนปิดแอปจะบวกต่อจากค่านี้) + ปิดแจ้งเตือนของห้องที่อ่านแล้ว
 */
export function BadgeSync() {
  const badge = useBadge();
  const [pref, setPref] = useState(0);
  useEffect(() => {
    const h = () => setPref((x) => x + 1);
    window.addEventListener("badge-pref", h);
    return () => window.removeEventListener("badge-pref", h);
  }, []);
  useEffect(() => {
    const on = badgeEnabled();
    const n = on ? badge.total : 0;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (n > 0) void nav.setAppBadge?.(n).catch(() => {});
    else void nav.clearAppBadge?.().catch(() => {});
    const base = document.title.replace(/^\(\d+\+?\)\s*/, "");
    document.title = n > 0 ? `(${n > 99 ? "99+" : n}) ${base}` : base;
    navigator.serviceWorker?.controller?.postMessage({ t: "badge", total: n, unread: Object.keys(badge.rooms), on });
  }, [badge, pref]);
  return null;
}
