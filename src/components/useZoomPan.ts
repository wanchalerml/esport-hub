"use client";
/**
 * ซูม/ลากแบบเดียวกันทุกตัวดู (#screen-share-desktop-only ③ · #photo-viewer)
 * สองนิ้ว (pinch) · แตะสองครั้ง = 1× ↔ 2.5× · ลากเลื่อนตอนซูม · ล้อเมาส์ · สูงสุด 5×
 * ตัวเลือก: ปัดลงตอนไม่ซูม (onSwipeDown) · ปัดซ้าย/ขวาตอนไม่ซูม (onSwipeX · #photo-swipe) · แตะพื้นว่างนอกเนื้อหา (onTapEmpty)
 * ทิศการปัดล็อกตั้งแต่ขยับเกิน 10px แรก (ลงหรือข้าง) → ปัดเฉียงไม่ทั้งปิดทั้งเปลี่ยนรูป · ซูมอยู่ = ลากเลื่อนรูปอย่างเดียว
 */
import { useRef, useState, type PointerEvent, type WheelEvent } from "react";

export const MAX_ZOOM = 5;
export type View = { scale: number; x: number; y: number };
const clampScale = (s: number) => Math.min(MAX_ZOOM, Math.max(1, s));
const SWIPE_CLOSE = 90;
const SWIPE_X = 60;
const AXIS_LOCK = 10;

export function useZoomPan(opts: { onSwipeDown?: () => void; onTapEmpty?: () => void; onSwipeX?: (dir: 1 | -1) => void } = {}) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const start = useRef<{ x: number; y: number; empty: boolean; multi: boolean; axis: "x" | "y" | null } | null>(null);
  const lastTap = useRef(0);
  const [drag, setDrag] = useState(0);
  const [dragX, setDragX] = useState(0);
  /** นิ้วอยู่บนจอ (ผู้เรียกใช้ปิด transition ระหว่างลาก) */
  const [touching, setTouching] = useState(false);

  const zoomTo = (scale: number) => setView((v) => (clampScale(scale) === 1 ? { scale: 1, x: 0, y: 0 } : { ...v, scale: clampScale(scale) }));
  const dist = () => {
    const [a, b] = [...pts.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const end = (id: number) => {
    pts.current.delete(id);
    if (pts.current.size < 2) pinch.current = null;
    if (pts.current.size === 0) setTouching(false);
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("button")) return;
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setTouching(true);
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointer หายไปแล้ว (เช่นแตะเร็วมาก) = ไม่เป็นไร */
      }
      if (pts.current.size === 1) start.current = { x: e.clientX, y: e.clientY, empty: e.target === e.currentTarget, multi: false, axis: null };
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
      } else if (pts.current.size === 1 && start.current && !start.current.multi) {
        const s = start.current;
        const dx = cur.x - s.x;
        const dy = cur.y - s.y;
        if (!s.axis && Math.hypot(dx, dy) > AXIS_LOCK) s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (s.axis === "y" && opts.onSwipeDown) setDrag(Math.max(0, dy));
        if (s.axis === "x" && opts.onSwipeX) setDragX(dx);
      }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      const single = pts.current.size === 1 && s && !s.multi;
      end(e.pointerId);
      setDrag(0);
      setDragX(0);
      if (!single || !s || view.scale > 1) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (opts.onSwipeDown && s.axis === "y" && dy > SWIPE_CLOSE && Math.abs(dx) < dy) return opts.onSwipeDown();
      if (opts.onSwipeX && s.axis === "x" && Math.abs(dx) > SWIPE_X) return opts.onSwipeX(dx < 0 ? 1 : -1);
      if (opts.onTapEmpty && s.empty && Math.hypot(dx, dy) < 10) opts.onTapEmpty();
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => {
      end(e.pointerId);
      pinch.current = null;
      setDrag(0);
      setDragX(0);
    },
    onWheel: (e: WheelEvent<HTMLElement>) => zoomTo(view.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)),
  };
  /** transform ของเนื้อหา (รวมระยะปัดลงตอนลาก) */
  const transform = `translate(${view.x + dragX}px, ${view.y + drag}px) scale(${view.scale})`;
  return { view, zoomTo, handlers, transform, drag, dragX, touching };
}
