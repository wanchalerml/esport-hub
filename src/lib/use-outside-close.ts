"use client";
import { useEffect, useRef, type RefObject } from "react";
import { pushLayer } from "./back-layers";

/**
 * #links-tap-outside: แตะที่ว่างแล้วเมนูปิด — ตัวกลางตัวเดียวของทุกเมนู
 * - แตะนอกเมนู = ปิดอย่างเดียว แตะนั้นไม่ไปถึงลิงก์/ปุ่ม/กดค้างที่อยู่ใต้นิ้ว (เลื่อนจอยังได้)
 * - แตะในแถบพิมพ์ · หน้าต่างที่ทับอยู่ · จอสาย/สายเข้า = ปิดเมนูแล้วทำงานของปุ่มนั้นต่อในแตะเดียว
 * - เปิดได้ครั้งละ 1 เมนู · Esc และปุ่มย้อนกลับของแอป (window.__arenaBack) ปิดได้ · โฟกัสกลับปุ่มที่เปิด
 * - มีฟอร์มกรอกค้างหรือคำถามยืนยันในเมนู (form / [data-hold]) = แตะนอกไม่ปิด
 * parts = ส่วนที่นับเป็น "ในเมนู" (ref หรือ selector) · ตัวสุดท้าย = ปุ่มที่เปิด
 * keys: false = เมนูนั้นจัดการ Esc/ย้อนกลับ/โฟกัสเองแล้ว (เช่น useBackLayer)
 */
type Part = RefObject<Element | null> | string;
const THROUGH = ".composer, .incoming-call, .call-btn.end, [role=dialog], [role=alertdialog]";
const HOLD = "form:not(.search-row), [data-hold]";

let current: { id: number; close: () => void } | null = null;
let seq = 0;

/** กลืนแตะนี้ทั้งครั้ง (กด → ยก → click) · เลิกเมื่อเลื่อนจอ (pointercancel) หรือเริ่มแตะใหม่ */
function swallowTap() {
  let t: ReturnType<typeof setTimeout> | undefined;
  const eat = (e: Event) => {
    if (e.type === "click" && (e as MouseEvent).detail === 0) return; // กดด้วยคีย์บอร์ด
    e.stopPropagation();
    if (e.type !== "pointerup" && e.cancelable) e.preventDefault();
    if (e.type === "click" || e.type === "auxclick") done();
  };
  const lifted = () => {
    clearTimeout(t);
    t = setTimeout(done, 400);
  };
  const EATEN = ["pointerup", "mousedown", "mouseup", "click", "auxclick", "contextmenu"];
  const done = () => {
    clearTimeout(t);
    for (const k of EATEN) document.removeEventListener(k, eat, true);
    document.removeEventListener("pointerup", lifted, true);
    document.removeEventListener("pointercancel", done, true);
    document.removeEventListener("pointerdown", done, true);
  };
  document.addEventListener("pointerup", lifted, true);
  for (const k of EATEN) document.addEventListener(k, eat, true);
  document.addEventListener("pointercancel", done, true);
  // ผูกระหว่าง pointerdown ของแตะนี้เอง → เริ่มนับจากแตะครั้งถัดไป (DOM ไม่เรียกตัวฟังที่เพิ่งเพิ่มในรอบเดียวกัน)
  document.addEventListener("pointerdown", done, true);
}

export function useOutsideClose(open: boolean, close: () => void, parts: Part[], { keys = true }: { keys?: boolean } = {}) {
  const live = useRef({ close, parts });
  live.current = { close, parts };
  useEffect(() => {
    if (!open) return;
    const els = () => live.current.parts.flatMap((p) => (typeof p === "string" ? [...document.querySelectorAll(p)] : p.current ? [p.current] : []));
    const was = document.activeElement;
    const refocus = () => {
      if (!keys) return;
      const last = live.current.parts.at(-1);
      const el = typeof last === "string" ? document.querySelector(last) : last?.current;
      const btn = el?.matches("button, a") ? el : (el?.querySelector("[aria-expanded]") ?? was);
      if (btn instanceof HTMLElement && btn.isConnected) btn.focus({ preventScroll: true });
    };
    const held = () => els().some((e) => e.querySelector(HOLD));

    const id = ++seq;
    const before = current;
    current = { id, close: () => live.current.close() };
    before?.close();

    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      const mine = els();
      if (!t || mine.some((m) => m.contains(t)) || held()) return;
      const on = t.closest(THROUGH);
      if (!on || mine.some((m) => on.contains(m) && !on.matches(".composer"))) {
        e.stopPropagation();
        swallowTap();
        refocus();
      }
      live.current.close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || held()) return;
      live.current.close();
      refocus();
    };
    document.addEventListener("pointerdown", onDown, true);
    if (keys) window.addEventListener("keydown", onKey);
    const unlayer = keys ? pushLayer(() => (live.current.close(), refocus(), true)) : undefined;
    return () => {
      if (current?.id === id) current = null;
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      unlayer?.();
    };
  }, [open, keys]);
}
