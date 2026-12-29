"use client";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";

const GAP = 8;
const FULL_H = 128;
/** นิ้วแตะจริงขยับได้ถึงราว 15px แล้วเบราว์เซอร์ยังนับเป็นการแตะ — ต่ำกว่านี้ห้ามถือว่าลาก ไม่งั้นแตะแล้วไม่ขยาย (#call-expand-btn) */
const DRAG_MIN = 15;
/** เหลือที่น้อยกว่านี้ (แป้นพิมพ์เปิดบนจอเล็ก) = ซ่อนภาพไว้ก่อน ไม่บังช่องพิมพ์ (ภาพ/เสียงไม่หยุด · แถบสายยังอยู่) */
const MIN_H = 56;

type Box = { w: number; h: number; maxX: number; maxY: number };

/**
 * #call-minimize: หน้าต่างภาพเล็กตอนย่อจอโทร — ใช้ <video> ตัวเดิม เปลี่ยนแค่ style (ไม่ถอด element ไม่ตั้ง srcObject ใหม่)
 * อยู่ใต้แถบสาย ลากได้ในช่องข้อความเท่านั้น (ระหว่างแถบสายกับช่องพิมพ์) · แตะ (ไม่ได้ลาก) = onTap
 */
export function useMiniVideo(bar: RefObject<HTMLDivElement | null>, on: boolean, onTap: () => void) {
  const [box, setBox] = useState<Box | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = bar.current;
    const chat = el?.closest<HTMLElement>(".chat");
    if (!on || !el || !chat) return;
    setAt({ x: 0, y: 0 });
    const composer = chat.querySelector<HTMLElement>(".composer");
    const fit = () => {
      const b = el.getBoundingClientRect();
      const end = composer ? composer.getBoundingClientRect().top : chat.getBoundingClientRect().bottom;
      const free = end - b.bottom - GAP * 2;
      if (free < MIN_H) return setBox(null);
      const h = Math.min(FULL_H, Math.floor(free));
      const w = Math.round(h * 0.75);
      setBox({ w, h, maxX: Math.max(0, b.width - GAP * 2 - w), maxY: Math.max(0, free - h) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    for (const x of [el, chat, composer]) if (x) ro.observe(x);
    return () => ro.disconnect();
  }, [on, bar]);

  if (!on) return { style: undefined, handlers: undefined };
  // at.x = ระยะไปทางซ้ายจากมุมขวาบน · จอเปลี่ยนขนาด = หนีบให้อยู่ในช่องเสมอ
  const x = Math.min(at.x, box?.maxX ?? 0);
  const y = Math.min(at.y, box?.maxY ?? 0);
  return {
    style: box ? { width: box.w, height: box.h, transform: `translate(${-x}px, ${y}px)` } : { width: 1, height: 1, opacity: 0, pointerEvents: "none" as const },
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        dragged.current = false;
        drag.current = { px: e.clientX, py: e.clientY, x, y, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d || !box) return;
        const dx = e.clientX - d.px;
        const dy = e.clientY - d.py;
        if (!d.moved && Math.hypot(dx, dy) < DRAG_MIN) return;
        d.moved = dragged.current = true;
        setAt({ x: Math.min(box.maxX, Math.max(0, d.x - dx)), y: Math.min(box.maxY, Math.max(0, d.y + dy)) });
      },
      onPointerUp: () => (drag.current = null),
      onPointerCancel: () => (drag.current = null),
      onClick: () => {
        if (!dragged.current) onTap();
      },
    },
  };
}

/**
 * ย่อจอโทรแล้ว ลิงก์ในหน้า (← · ชื่อคู่สาย · เมนู) กดได้ แต่ออกจากหน้า = วางสาย → ถามก่อน ห้ามวางให้เงียบ ๆ
 * ดักที่ window ช่วง capture (ก่อนตัวจัดการของ Next) · เปิดแท็บใหม่/ดาวน์โหลด/ลิงก์ในหน้าเดิม = ไม่ถาม
 */
export function useLeaveAsk(on: boolean, text: string) {
  useEffect(() => {
    if (!on) return;
    const h = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement && !!n.href);
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || "stay" in a.dataset) return; // data-stay = เปิดในหน้าเดิม (ตัวดูรูป)
      const to = new URL(a.href, location.href);
      if (!/^https?:$/.test(to.protocol) || (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search)) return;
      if (window.confirm(text)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("click", h, true);
    return () => window.removeEventListener("click", h, true);
  }, [on, text]);
}

