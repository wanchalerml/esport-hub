"use client";
/**
 * ซูม/ลากแบบเดียวกันทุกตัวดู (#screen-share-desktop-only ③ · #photo-viewer)
 * สองนิ้ว (pinch) · แตะสองครั้ง = 1× ↔ 2.5× · ลากเลื่อนตอนซูม · ล้อเมาส์ · สูงสุด 5×
 * ตัวเลือก: ปัดลงตอนไม่ซูม (onSwipeDown) · แตะพื้นว่างนอกเนื้อหา (onTapEmpty)
 */
import { useRef, useState, type PointerEvent, type WheelEvent } from "react";

export const MAX_ZOOM = 5;
export type View = { scale: number; x: number; y: number };
const clampScale = (s: number) => Math.min(MAX_ZOOM, Math.max(1, s));
const SWIPE_CLOSE = 90;

export function useZoomPan(opts: { onSwipeDown?: () => void; onTapEmpty?: () => void } = {}) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const start = useRef<{ x: number; y: number; empty: boolean; multi: boolean } | null>(null);
  const lastTap = useRef(0);
  const [drag, setDrag] = useState(0);

  const zoomTo = (scale: number) => setView((v) => (clampScale(scale) === 1 ? { scale: 1, x: 0, y: 0 } : { ...v, scale: clampScale(scale) }));
  const dist = () => {
    const [a, b] = [...pts.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const end = (id: number) => {
    pts.current.delete(id);
    if (pts.current.size < 2) pinch.current = null;
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("button")) return;
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointer หายไปแล้ว (เช่นแตะเร็วมาก) = ไม่เป็นไร */
      }
      if (pts.current.size === 1) start.current = { x: e.clientX, y: e.clientY, empty: e.target === e.currentTarget, multi: false };
      if (pts.current.size === 2) {
        pinch.current = { dist: dist(), scale: view.scale };
        if (start.current) start.current.multi = true;
      } else if (e.pointerType !== "mouse") {
        // แตะสองครั้ง (จอสัมผัส) · เมาส์ใช้ dblclick
        const now = Date.now();
        if (now - lastTap.current < 300) {
          zoomTo(view.scale > 1 ? 1 : 2.5);
          lastTap.current = -now;
        } else lastTap.current = now;
      }
    },
    onDoubleClick: () => Date.now() + lastTap.current > 400 && zoomTo(view.scale > 1 ? 1 : 2.5),
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const prev = pts.current.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pts.current.set(e.pointerId, cur);
      if (pts.current.size === 2 && pinch.current) {
        const p = pinch.current;
        zoomTo((p.scale * dist()) / Math.max(1, p.dist));
      } else if (pts.current.size === 1 && view.scale > 1) {
        setView((v) => ({ ...v, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
      } else if (pts.current.size === 1 && opts.onSwipeDown && start.current && !start.current.multi) {
        setDrag(Math.max(0, cur.y - start.current.y));
      }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      const single = pts.current.size === 1 && s && !s.multi;
      end(e.pointerId);
      setDrag(0);
      if (!single || !s || view.scale > 1) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (opts.onSwipeDown && dy > SWIPE_CLOSE && Math.abs(dx) < dy) return opts.onSwipeDown();
      if (opts.onTapEmpty && s.empty && Math.hypot(dx, dy) < 10) opts.onTapEmpty();
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      end(e.pointerId);
      pinch.current = null;
      setDrag(0);
    },
    onWheel: (e: WheelEvent<HTMLElement>) => zoomTo(view.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)),
  };
  /** transform ของเนื้อหา (รวมระยะปัดลงตอนลาก) */
  const transform = `translate(${view.x}px, ${view.y + drag}px) scale(${view.scale})`;
  return { view, zoomTo, handlers, transform, drag };
}
