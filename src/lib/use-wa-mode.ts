"use client";
import { useEffect, useState } from "react";
import { isWaMode } from "./arena-nav-hide";

/** อยู่ในโหมด Arena Super Apps ไหม (#arena-wa-mode) — false ตอน render ฝั่ง server แล้วอัปเดตหลังโหลด */
export function useWaMode(): boolean {
  const [wa, setWa] = useState(false);
  useEffect(() => setWa(isWaMode()), []);
  return wa;
}
