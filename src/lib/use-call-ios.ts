"use client";
import { useEffect } from "react";
import { isIos } from "./audio-output";

const NOTE_KEY = "ios-call-note";
/** #ios-call-sound: iPhone สายแรก = บอกครั้งเดียวว่าปิดจอ/สลับแอปแล้วอีกฝ่ายจะไม่ได้ยิน · จำไม่ได้ (ปิด storage) = ไม่ขึ้น กันขึ้นทุกสาย */
export function takeIosCallNote(): boolean {
  if (!isIos()) return false;
  try {
    if (localStorage.getItem(NOTE_KEY)) return false;
    localStorage.setItem(NOTE_KEY, "1");
    return localStorage.getItem(NOTE_KEY) === "1";
  } catch {
    return false;
  }
}

/** กันจอดับเองระหว่างสาย · ระบบปล่อยเองเมื่อหน้าซ่อน → กลับมาขอใหม่ · จบสาย = ปล่อย · ไม่รองรับ = ข้าม */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let off = false;
    let asking = false;
    const get = async () => {
      if (off || asking || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      asking = true;
      const l = await navigator.wakeLock.request("screen").catch(() => null);
      asking = false;
      if (off) void l?.release().catch(() => {});
      else lock = l;
    };
    void get();
    document.addEventListener("visibilitychange", get);
    return () => {
      off = true;
      document.removeEventListener("visibilitychange", get);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
