"use client";
import { useEffect, useRef, useState } from "react";
import { currentBadge, hubConnected, onHub } from "./hub-client";
import type { Badge, HubEvent, HubPulse } from "@/realtime/user-hub";

/** ฟัง event realtime ใน component (handler ล่าสุดเสมอ ไม่ต้องใส่ deps) */
export function useHub(handler: (ev: HubEvent | HubPulse | { t: "resync" }) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(
    () =>
      onHub((e) => {
        if (e.t !== "status" && e.t !== "badge" && e.t !== "live") ref.current(e);
      }),
    [],
  );
}

/** ต่อ realtime อยู่ไหม (หลุด = หน้าใช้ fallback ถามเป็นระยะ) */
export function useHubConnected(): boolean {
  const [c, setC] = useState(false);
  useEffect(() => {
    setC(hubConnected());
    return onHub((e) => {
      if (e.t === "status") setC(e.connected);
    });
  }, []);
  return c;
}

/** ตัวเลขยังไม่อ่าน (#esport-app-badge) */
export function useBadge(): Badge {
  const [b, setB] = useState<Badge>({ total: 0, rooms: {} });
  useEffect(() => {
    setB(currentBadge());
    return onHub((e) => {
      if (e.t === "badge") setB(e.badge);
    });
  }, []);
  return b;
}
