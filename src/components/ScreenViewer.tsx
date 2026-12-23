"use client";
/**
 * ดูจอที่คนอื่นแชร์ / วิดีโอของอีกฝั่งแบบเต็มจอ + ซูม (#screen-share-desktop-only ③)
 * - เต็มหน้าจอ: ทับทั้งหน้า (fixed) + ขอ Fullscreen API ถ้ามี (iPhone ไม่มี = ทับทั้งหน้าแทน)
 * - ซูม: สองนิ้ว (pinch) · แตะสองครั้ง = 1× ↔ 2.5× · ลากเลื่อนตอนซูม · ล้อเมาส์บนคอม · สูงสุด 5×
 * - ใช้ MediaStream เดิม (ไม่ต่อสายใหม่) · วิดีโอในหน้านี้ปิดเสียง (เสียงยังมาจากตัวเล่นเดิม ไม่ซ้อน)
 */
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export const MAX_ZOOM = 5;
type View = { scale: number; x: number; y: number };
const clampScale = (s: number) => Math.min(MAX_ZOOM, Math.max(1, s));

export function ScreenViewer({ stream, title, labels, onClose }: { stream: MediaStream; title: string; labels: { close: string; hint: string }; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const lastTap = useRef(0);

  useEffect(() => {
    if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream;
  }, [stream]);
  useEffect(() => {
    const el = box.current;
    void el?.requestFullscreen?.().catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    let wasFull = false;
    // ออกจากเต็มจอด้วยปุ่มย้อนกลับ/Esc ของเบราว์เซอร์ = ปิดหน้าดูด้วย
    const onFs = () => {
      if (document.fullscreenElement) wasFull = true;
      else if (wasFull) onClose();
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    };
  }, [onClose]);

  const zoomTo = (scale: number) => setView((v) => (clampScale(scale) === 1 ? { scale: 1, x: 0, y: 0 } : { ...v, scale: clampScale(scale) }));
  const dist = () => {
    const [a, b] = [...pts.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  return (
    <div
      ref={box}
      className="screen-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="screen-viewer"
      data-zoom={view.scale.toFixed(2)}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          /* pointer หายไปแล้ว (เช่นแตะเร็วมาก) = ไม่เป็นไร */
        }
        if (pts.current.size === 2) pinch.current = { dist: dist(), scale: view.scale };
        else if (e.pointerType !== "mouse") {
          // แตะสองครั้ง (จอสัมผัส) · เมาส์ใช้ dblclick
          const now = Date.now();
          if (now - lastTap.current < 300) {
            zoomTo(view.scale > 1 ? 1 : 2.5);
            lastTap.current = -now;
          } else lastTap.current = now;
        }
      }}
      onDoubleClick={() => Date.now() + lastTap.current > 400 && zoomTo(view.scale > 1 ? 1 : 2.5)}
      onPointerMove={(e) => {
        const prev = pts.current.get(e.pointerId);
        if (!prev) return;
        const cur = { x: e.clientX, y: e.clientY };
        pts.current.set(e.pointerId, cur);
        if (pts.current.size === 2 && pinch.current) {
          const p = pinch.current;
          zoomTo((p.scale * dist()) / Math.max(1, p.dist));
        } else if (pts.current.size === 1 && view.scale > 1) {
          setView((v) => ({ ...v, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
        }
      }}
      onPointerUp={(e) => {
        pts.current.delete(e.pointerId);
        if (pts.current.size < 2) pinch.current = null;
      }}
      onPointerCancel={(e) => {
        pts.current.delete(e.pointerId);
        pinch.current = null;
      }}
      onWheel={(e) => zoomTo(view.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}
    >
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        data-testid="screen-viewer-video"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      />
      <div className="screen-viewer-bar">
        <span className="help">{labels.hint}</span>
        <button type="button" className="ibtn" aria-label={labels.close} title={labels.close} data-testid="screen-viewer-close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}
