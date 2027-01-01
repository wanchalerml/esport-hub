"use client";
import { useEffect, type RefObject } from "react";

/** กะพริบตาจังหวะสุ่ม 2–6 วิ (ใส่ data-blinking 150 ms) · เฉพาะตอนว่าง · prefers-reduced-motion = ไม่กะพริบ */
export function useRandomBlink(eyes: RefObject<SVGGElement | null>, on: boolean) {
  useEffect(() => {
    if (!on || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let t = 0;
    const next = () => {
      t = window.setTimeout(() => {
        eyes.current?.setAttribute("data-blinking", "1");
        window.setTimeout(() => eyes.current?.removeAttribute("data-blinking"), 150);
        next();
      }, 2000 + Math.random() * 4000);
    };
    next();
    return () => window.clearTimeout(t);
  }, [eyes, on]);
}
