"use client";
import { useEffect, useState } from "react";
import { androidIntent, detectInApp, isAndroid, isIOS } from "@/lib/in-app";

type Labels = { title: string; ios: string; android: string; open: string; copy: string; copied: string; dismiss: string; float: string };

/**
 * ถ้ายังอยู่ในเบราว์เซอร์ในแอปหลังพยายามพาออก (#esport-open-external): iPhone รอ ~1.5 วิ แล้วขึ้นแถบใหญ่บอกวิธีเปิดใน Safari + คัดลอกลิงก์
 * Android = ปุ่มเปิดใน Chrome (intent) + คัดลอก · ปิดแถบได้ แต่ปุ่ม "เปิดในเบราว์เซอร์" ค้างไว้ · ใช้งานต่อในแอปได้ (ลิงก์อีเมลยังล็อกอินได้)
 */
export function InAppBanner({ l }: { l: Labels }) {
  const [app, setApp] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ua, setUa] = useState("");
  useEffect(() => {
    const a = detectInApp(navigator.userAgent);
    if (!a || matchMedia("(display-mode: standalone)").matches) return;
    const t = setTimeout(() => {
      // #invite-to-superapp: หน้าลิงก์เชิญมีการ์ดเปิดนอกแอปของตัวเองแล้ว (ปุ่ม + ภาพสอน) → ไม่ขึ้นแถบซ้ำ
      if (document.querySelector("[data-testid=invite-open-outside]")) return;
      setUa(navigator.userAgent);
      setApp(a);
      setShow(true);
    }, isIOS(navigator.userAgent) ? 1500 : 800);
    return () => clearTimeout(t);
  }, []);
  if (!app) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
    } catch {
      const i = document.createElement("input");
      i.value = location.href;
      document.body.appendChild(i);
      i.select();
      document.execCommand("copy");
      i.remove();
    }
    setCopied(true);
  };
  const open = () => {
    if (isAndroid(ua)) location.href = androidIntent(location.href);
    else if (isIOS(ua)) location.href = `x-safari-${location.href}`;
  };
  if (!show)
    return (
      <button type="button" className="inapp-float" data-testid="inapp-float" onClick={() => setShow(true)}>
        {l.float}
      </button>
    );
  return (
    <div className="inapp-banner" role="dialog" aria-live="polite" data-testid="inapp-banner" data-app={app}>
      <strong>{l.title}</strong>
      <p>{isIOS(ua) ? l.ios : l.android}</p>
      <div className="inapp-actions">
        {isAndroid(ua) && (
          <button type="button" className="btn btn-primary" onClick={open} data-testid="inapp-open">
            {l.open}
          </button>
        )}
        <button type="button" className="btn" onClick={() => void copy()} data-testid="inapp-copy">
          {copied ? l.copied : l.copy}
        </button>
        <button type="button" className="btn-sm" onClick={() => setShow(false)}>
          {l.dismiss}
        </button>
      </div>
    </div>
  );
}
