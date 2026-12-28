"use client";
import { useEffect, useState } from "react";

/**
 * #call-ui: ขนาดตัวหนังสือเฉพาะหน้าสาย 4 ระดับ (เล็ก/ปกติ/ใหญ่/ใหญ่มาก) · จำไว้ในเครื่อง
 * ขนาดทั้งแอป = เมนู TextZoom ของแอป Android (arena #113) — คูณกันได้ หน้าสายจึงต้องไม่ล้นที่ ใหญ่มาก + 150%
 */
export const CALL_TEXT_KEY = "call-text-size";
export const CALL_TEXT_MAX = 3;
const DEFAULT = 1;

export function readCallText(): number {
  try {
    const raw = localStorage.getItem(CALL_TEXT_KEY);
    const n = Number(raw);
    return raw !== null && Number.isInteger(n) && n >= 0 && n <= CALL_TEXT_MAX ? n : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function useCallText(): [number, (n: number) => void] {
  const [size, setSize] = useState(DEFAULT);
  useEffect(() => setSize(readCallText()), []);
  return [
    size,
    (n) => {
      const v = Math.min(CALL_TEXT_MAX, Math.max(0, n));
      setSize(v);
      try {
        localStorage.setItem(CALL_TEXT_KEY, String(v));
      } catch {
        // ไม่มีที่เก็บ = ใช้เฉพาะสายนี้
      }
    },
  ];
}
