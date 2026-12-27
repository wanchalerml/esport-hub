"use client";
import { useEffect } from "react";
import { arenaBack } from "@/lib/back-layers";

declare global {
  interface Window {
    __arenaBack?: () => string;
  }
}

/** ติด window.__arenaBack ให้แอป Android เรียกตอนกดปุ่มย้อนกลับของเครื่อง (#photo-viewer ข้อ 2) */
export function ArenaBack() {
  useEffect(() => {
    window.__arenaBack = arenaBack;
    return () => {
      if (window.__arenaBack === arenaBack) delete window.__arenaBack;
    };
  }, []);
  return null;
}
