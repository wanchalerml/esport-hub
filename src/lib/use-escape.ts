"use client";
import { useEffect, useRef } from "react";

/**
 * Esc ปิดเมนู/หน้าต่าง (#esport-responsive) — ทำงานเฉพาะตอนเปิดอยู่
 * ผูก listener ครั้งเดียวต่อการเปิด: เดิมผูกใหม่ทุกครั้งที่วาดใหม่ → listener ตัวอื่นที่ได้ Esc ก่อนทำให้หน้าวาดใหม่ทันที
 * = ตัวเก่าถูกถอดกลางเหตุการณ์ ตัวใหม่ไม่อยู่ในรอบนี้ → กด Esc แล้วแผ่นไม่ปิด (เจอใน CI ของ #223)
 */
export function useEscape(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}
