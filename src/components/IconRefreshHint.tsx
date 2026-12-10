"use client";
import { useEffect, useState } from "react";
import { APP_MODE_KEY } from "@/lib/app-mode";
import { ICON_V, iconUrl } from "@/lib/icon-version";
import { readSeen, shouldShowIconHint, writeSeen } from "@/lib/icon-hint";
import { isIos } from "@/lib/install";
import { IconButton } from "@/components/Icon";

type Labels = { title: string; android: string; ios: string; close: string };

function superApp(): boolean {
  if (location.pathname.startsWith("/chat") && location.hostname === "app.aaiixz.com") return true;
  if (new URLSearchParams(location.search).get("app") === "superapp") return true;
  try {
    return sessionStorage.getItem(APP_MODE_KEY) === "superapp";
  } catch {
    return false;
  }
}

/**
 * #icon-refresh-hint-chat: แอปที่ติดตั้งไว้ (standalone) ก่อนไอคอน v3 → แถบครั้งเดียวบอกให้ติดตั้งใหม่ + วิธีทำ Android/iPhone
 * ขึ้นแล้วจำทันที (ครั้งเดียว) · X ปิด · เปิดในเบราว์เซอร์ปกติ/ติดตั้งใหม่ = จำเวอร์ชันปัจจุบันไว้ ไม่ขึ้น · Super Apps ไม่ขึ้น
 */
export function IconRefreshHint({ l }: { l: Labels }) {
  const [mode, setMode] = useState<null | "ios" | "android">(null);
  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const sa = superApp();
    const seen = readSeen();
    if (shouldShowIconHint({ standalone, superapp: sa, seen, current: ICON_V })) {
      setMode(isIos(navigator.userAgent, navigator.maxTouchPoints) ? "ios" : "android");
    }
    if (!sa) writeSeen(ICON_V); // ครั้งเดียว: เห็นแล้ว (หรือใช้ในเบราว์เซอร์ = ติดตั้งครั้งหน้าได้ไอคอนใหม่อยู่แล้ว)
    const installed = () => writeSeen(ICON_V);
    window.addEventListener("appinstalled", installed);
    return () => window.removeEventListener("appinstalled", installed);
  }, []);
  if (!mode) return null;
  return (
    <div className="icon-hint" role="status" data-testid="icon-hint" data-os={mode}>
      <img src={iconUrl("/chat/icons/icon-192.png")} alt="" width={40} height={40} className="icon-hint-img" />
      <div className="icon-hint-body">
        <strong>{l.title}</strong>
        <p>{mode === "ios" ? l.ios : l.android}</p>
      </div>
      <IconButton name="x" label={l.close} data-testid="icon-hint-close" onClick={() => setMode(null)} />
    </div>
  );
}
