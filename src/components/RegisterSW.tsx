"use client";
import { useEffect } from "react";
import { installCapture } from "./Install";

// โหลดโมดูล Install ทุกหน้า → เก็บ beforeinstallprompt ได้ตั้งแต่ต้น
void installCapture;

export function RegisterSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
