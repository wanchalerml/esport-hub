"use client";
import { useEffect, useState } from "react";

/** เวลาปัจจุบันที่อัปเดตเป็นระยะ (#presence-status: จุดเขียวหายเองเมื่อเกิน 2 นาทีโดยไม่ต้องโหลดใหม่) */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
