"use client";
/**
 * ดูรูปเต็มจอทับหน้าเดิม (#photo-viewer · Kelvin 27 ธ.ค.)
 * เดิมแตะรูป = เปิดไฟล์รูปทับหน้า (target=_blank) → ในแอปเหลือรูปบนพื้นดำ ไม่มีปุ่มกลับ
 * ตอนนี้: ไม่ออกจากหน้า (ห้อง/ตำแหน่งเลื่อน/WebSocket เดิม) · ปิดได้ด้วย ปุ่มปิด · Esc · แตะพื้นว่าง · ปัดลง · ปุ่มย้อนกลับ (เบราว์เซอร์/แอป)
 * ซูมแบบเดียวกับ ScreenViewer (useZoomPan)
 */
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { useZoomPan } from "./useZoomPan";
import { useBackLayer } from "@/lib/use-back-layer";
import { onIncomingCall } from "@/lib/back-layers";

export type PhotoLabels = {
  title: string;
  close: string;
  hint: string;
  open: string;
};

export function PhotoViewer({
  src,
  alt,
  labels,
  onClose,
}: {
  src: string;
  alt?: string;
  labels: PhotoLabels;
  onClose: () => void;
}) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const { view, handlers, transform, drag } = useZoomPan({
    onSwipeDown: onClose,
    onTapEmpty: onClose,
  });
  useBackLayer(true, onClose);
  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && (e.stopPropagation(), closeRef.current());
    window.addEventListener("keydown", onKey, true);
    // สายเข้า = ปิดรูปทันที ให้จอรับสายอยู่บนสุด (#photo-viewer-fix1)
    const offRing = onIncomingCall(() => closeRef.current());
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      offRing();
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prev;
    };
  }, []);
  // วางที่ body (ไม่ติด transform/overflow ของฟองข้อความ) · กันเหตุการณ์ไหลกลับไปที่ฟอง (React ส่งผ่าน portal) → แตะในตัวดูไม่เลือก/กดค้างข้อความ
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      className="photo-viewer-root"
      onClick={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onTouchStart={stop}
      onTouchEnd={stop}
      onContextMenu={stop}
      onDoubleClick={stop}
      onKeyDown={stop}
    >
      <div
        className="screen-viewer photo-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={labels.title}
        data-testid="photo-viewer"
        data-zoom={view.scale.toFixed(2)}
        style={
          drag
            ? { background: `rgba(0, 0, 0, ${Math.max(0.35, 1 - drag / 300)})` }
            : undefined
        }
        {...handlers}
      >
        <img
          src={src}
          alt={alt ?? ""}
          draggable={false}
          data-testid="photo-viewer-img"
          style={{ transform }}
        />
        <div className="screen-viewer-bar">
          <span className="help">{labels.hint}</span>
          <button
            ref={closeBtn}
            type="button"
            className="ibtn photo-close"
            aria-label={labels.close}
            title={labels.close}
            data-testid="photo-viewer-close"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * รูปที่แตะแล้วเปิด PhotoViewer · ยังเป็นลิงก์ (กดค้าง/คลิกกลาง/Ctrl เปิดแท็บใหม่ได้บนคอม) · โฟกัสกลับที่รูปเดิมตอนปิด
 * ใช้ได้ทั้งในหน้า server (หน้าแอดมิน) และ client
 */
export function PhotoThumb({
  src,
  full,
  alt,
  labels,
  children,
  className,
}: {
  src: string;
  full?: string;
  alt?: string;
  labels: PhotoLabels;
  children?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const href = full ?? src;
  return (
    <>
      <a
        ref={link}
        href={href}
        className={className}
        aria-label={alt ? `${labels.open} · ${alt}` : labels.open}
        data-testid="photo-thumb"
        data-stay=""
        onClick={(e) => {
          if (
            e.button !== 0 ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {children ?? <img src={src} alt={alt ?? ""} loading="lazy" />}
      </a>
      {open && (
        <PhotoViewer
          src={href}
          alt={alt}
          labels={labels}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() =>
              link.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
    </>
  );
}
