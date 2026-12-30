"use client";
import { useLayoutEffect, useRef } from "react";

const slots: HTMLElement[] = [];
const subs = new Set<() => void>();
/** ช่องล่าสุดที่อยู่บนจอ · ไม่มี = null (ใช้ที่พักใน layout) */
export const topSlot = (): HTMLElement | null => slots.filter((s) => s.isConnected).pop() ?? null;
export function onSlots(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** #call-stay: ที่วางแถบสาย 1:1 ของหน้านี้ (ใต้หัว) — CallHost ย้าย element เดิมของสายมาไว้ที่นี่ */
export function CallSlot() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    slots.push(el);
    for (const f of subs) f();
    // cleanup ของ layout effect ทำก่อน React ถอด DOM → สายย้ายออกทัน ไม่ถูกถอดไปกับหน้า
    return () => {
      slots.splice(slots.indexOf(el), 1);
      for (const f of subs) f();
    };
  }, []);
  return <div ref={ref} className="call-slot" />;
}
