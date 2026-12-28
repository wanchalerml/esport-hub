"use client";
import { useEffect } from "react";
import { arenaBack } from "@/lib/back-layers";

declare global {
  interface Window {
    __arenaBack?: () => string;
    /** ตัวย้อนกลับของ shell แอป (arena-superapp #121) — แผ่น/เมนูของ shell อยู่บนสุด ต้องได้ปิดก่อน */
    __arenaShellBack?: () => string;
  }
}

/** shell ปิดอะไรไปแล้ว ("handled") = จบ · ไม่งั้นหน้าแชทจัดการต่อ (รูป → "handled" · ในสาย → "background") */
export function arenaBackWithShell(): string {
  let r = "";
  try {
    r = window.__arenaShellBack?.() ?? "";
  } catch {
    r = "";
  }
  return r === "handled" ? "handled" : arenaBack();
}

/** ติด window.__arenaBack ให้แอป Android เรียกตอนกดปุ่มย้อนกลับของเครื่อง (#photo-viewer ข้อ 2) */
export function ArenaBack() {
  useEffect(() => {
    window.__arenaBack = arenaBackWithShell;
    return () => {
      if (window.__arenaBack === arenaBackWithShell) delete window.__arenaBack;
    };
  }, []);
  return null;
}
