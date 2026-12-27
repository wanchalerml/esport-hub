"use client";
/**
 * ดูจอที่คนอื่นแชร์ / วิดีโอของอีกฝั่งแบบเต็มจอ + ซูม (#screen-share-desktop-only ③)
 * - เต็มหน้าจอ: ทับทั้งหน้า (fixed) + ขอ Fullscreen API ถ้ามี (iPhone ไม่มี = ทับทั้งหน้าแทน)
 * - ซูม: สองนิ้ว (pinch) · แตะสองครั้ง = 1× ↔ 2.5× · ลากเลื่อนตอนซูม · ล้อเมาส์บนคอม · สูงสุด 5×
 * - ใช้ MediaStream เดิม (ไม่ต่อสายใหม่) · วิดีโอในหน้านี้ปิดเสียง (เสียงยังมาจากตัวเล่นเดิม ไม่ซ้อน)
 */
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import { useZoomPan } from "./useZoomPan";
import { onIncomingCall } from "@/lib/back-layers";

export { MAX_ZOOM } from "./useZoomPan";

export function ScreenViewer({ stream, title, labels, onClose }: { stream: MediaStream; title: string; labels: { close: string; hint: string }; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const { view, handlers, transform } = useZoomPan();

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
    // มีสายซ้อนเข้ามา = ออกจากหน้าดูจอ (Fullscreen อยู่ชั้นบนสุด จะบังปุ่มรับ/ปฏิเสธ) · สายเดิมยังอยู่ (#photo-viewer-fix1)
    const offRing = onIncomingCall(onClose);
    return () => {
      offRing();
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    };
  }, [onClose]);

  return (
    <div
      ref={box}
      className="screen-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="screen-viewer"
      data-zoom={view.scale.toFixed(2)}
      {...handlers}
    >
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        data-testid="screen-viewer-video"
        style={{ transform }}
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
