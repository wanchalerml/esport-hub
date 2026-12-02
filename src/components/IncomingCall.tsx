"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import { L } from "./L";
import { PHONE_ICON, VIDEO_ICON } from "@/lib/icon-style";

type Incoming = { room: string; caller_id: string; call_id: string; video: number; name: string | null };
const POLL_MS = 15_000;

/**
 * สายเข้าขณะอยู่หน้าอื่นในแอป (#esport-call-offline)
 * - เครื่องที่เปิดแจ้งเตือนแล้ว: push สายเข้าจาก service worker (ไม่ต้องถาม server ซ้ำ)
 * - เครื่องที่ยังไม่เปิด: ถามทุก 15 วิเฉพาะตอนหน้าจอเปิดอยู่ (ประหยัดโควตา Workers Free)
 * - กด "รับสาย" → เปิดห้องแชท → DO ส่งหน้ารับสายให้ทันที
 */
export function IncomingCall({ u }: { u: UI }) {
  const [calls, setCalls] = useState<Incoming[]>([]);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      clearTimeout(timer);
      if (stop) return;
      const pushOn = typeof Notification !== "undefined" && Notification.permission === "granted" && !!navigator.serviceWorker?.controller;
      if (document.visibilityState === "visible" && !pushOn) {
        try {
          const r = await fetch("/api/calls/incoming", { cache: "no-store" });
          if (r.status === 401 || r.status === 403) return; // ไม่ได้ล็อกอิน = หยุด
          if (r.ok) {
            const here = decodeURIComponent(location.pathname.replace(/^\/c\//, ""));
            setCalls(((await r.json()) as { calls: Incoming[] }).calls.filter((c) => c.room !== here));
          }
        } catch {
          // ออฟไลน์ = ข้าม
        }
      }
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    const vis = () => document.visibilityState === "visible" && void tick();
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  const c = calls[0];
  if (!c) return null;
  return (
    <div className="incoming-call" role="alertdialog" aria-live="assertive" aria-label={u.incomingCall}>
      <Icon name={c.video ? VIDEO_ICON : PHONE_ICON} size={24} />
      <span className="grow">{u.incomingCallFrom.replace("{name}", c.name ?? "?")}</span>
      <L href={`/c/${encodeURIComponent(c.room)}`} className="btn btn-primary" onClick={() => setCalls([])}>
        {u.openToAnswer}
      </L>
    </div>
  );
}
