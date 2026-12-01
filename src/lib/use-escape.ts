"use client";
import { useEffect } from "react";

/** Esc ปิดเมนู/หน้าต่าง (#esport-responsive) — ทำงานเฉพาะตอนเปิดอยู่ */
export function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
}
