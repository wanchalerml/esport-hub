"use client";
import { useEffect, useState } from "react";
import { androidIntent, detectInApp, isAndroid, isIOS } from "@/lib/in-app";

type Labels = { title: string; body: string; safari: string; chrome: string; step1: string; step2: string; guide: string };

/** Chrome บน iPhone: googlechromes://<host><path> = เปิด URL https เดียวกันใน Chrome */
export const iosChromeUrl = (href: string) => href.replace(/^https:\/\//, "googlechromes://");

/**
 * #invite-to-superapp (Kelvin 16:30 "เวลากดลิงก์เพิ่มเพื่อนให้เรียก chrome ในการเปิด"): เฉพาะหน้าลิงก์เชิญ · ตรวจ user-agent
 * สคริปต์ใน <head> (#esport-open-external) พาออกอัตโนมัติแล้ว 1 ครั้ง (Android = Chrome intent · LINE = ?openExternalBrowser=1 · iPhone = x-safari-)
 * ถ้ายังอยู่ในเบราว์เซอร์ในแอป → การ์ดนี้: iPhone = ปุ่มเปิดใน Safari / Chrome + ภาพสอน (เมนูจุดสามจุด → เปิดใน Safari) · Android = ปุ่มเปิดใน Chrome
 * Chrome ไม่มีในเครื่อง: Android intent มี browser_fallback_url · iPhone ปุ่ม Chrome ไม่ทำงาน → ใช้ปุ่ม Safari/ภาพสอน
 */
export function InviteOpenOutside({ l }: { l: Labels }) {
  const [ua, setUa] = useState<string | null>(null);
  const [href, setHref] = useState("");
  useEffect(() => {
    const u = navigator.userAgent;
    if (!detectInApp(u) || matchMedia("(display-mode: standalone)").matches) return;
    const h = new URL(location.href);
    h.searchParams.delete("openExternalBrowser");
    setHref(h.toString());
    setUa(u);
  }, []);
  if (!ua || (!isIOS(ua) && !isAndroid(ua))) return null;
  return (
    <div className="stack invite-outside" data-testid="invite-open-outside" role="region" aria-label={l.title}>
      <strong>{l.title}</strong>
      <p className="help" style={{ margin: 0 }}>{l.body}</p>
      {isIOS(ua) ? (
        <>
          <a className="btn btn-primary" href={`x-safari-${href}`} data-testid="invite-open-safari">
            {l.safari}
          </a>
          <a className="btn" href={iosChromeUrl(href)} data-testid="invite-open-chrome">
            {l.chrome}
          </a>
          <figure className="invite-guide" data-testid="invite-guide" style={{ margin: 0 }}>
            <svg viewBox="0 0 240 150" role="img" aria-label={l.guide} width="100%" style={{ maxWidth: 280 }}>
              <rect x="40" y="4" width="160" height="142" rx="16" fill="none" stroke="currentColor" strokeWidth="2" opacity=".5" />
              <rect x="48" y="14" width="144" height="22" rx="6" fill="currentColor" opacity=".12" />
              <circle cx="178" cy="25" r="9" fill="none" stroke="#F5B301" strokeWidth="2.5" />
              <g fill="currentColor"><circle cx="173" cy="25" r="1.5" /><circle cx="178" cy="25" r="1.5" /><circle cx="183" cy="25" r="1.5" /></g>
              <rect x="98" y="42" width="92" height="40" rx="6" fill="currentColor" opacity=".1" />
              <rect x="101" y="46" width="86" height="15" rx="4" fill="#F5B301" opacity=".35" />
              <text x="144" y="57" textAnchor="middle" fontSize="8.5" fill="currentColor">↗ Safari</text>
              <text x="144" y="74" textAnchor="middle" fontSize="8.5" fill="currentColor" opacity=".6">Chrome</text>
              <path d="M178 36 C 182 40, 186 44, 187 46" stroke="#F5B301" strokeWidth="2" fill="none" markerEnd="url(#ar)" />
              <defs>
                <marker id="ar" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 z" fill="#F5B301" />
                </marker>
              </defs>
            </svg>
            <figcaption className="help">
              1. {l.step1}
              <br />
              2. {l.step2}
            </figcaption>
          </figure>
        </>
      ) : (
        <a className="btn btn-primary" href={androidIntent(href)} data-testid="invite-open-chrome">
          {l.chrome}
        </a>
      )}
    </div>
  );
}
