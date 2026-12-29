"use client";
/**
 * ดูรูปเต็มจอทับหน้าเดิม (#photo-viewer · Kelvin 27 ธ.ค.)
 * เดิมแตะรูป = เปิดไฟล์รูปทับหน้า (target=_blank) → ในแอปเหลือรูปบนพื้นดำ ไม่มีปุ่มกลับ
 * ตอนนี้: ไม่ออกจากหน้า (ห้อง/ตำแหน่งเลื่อน/WebSocket เดิม) · ปิดได้ด้วย ปุ่มปิด · Esc · แตะพื้นว่าง · ปัดลง · ปุ่มย้อนกลับ (เบราว์เซอร์/แอป)
 * ซูมแบบเดียวกับ ScreenViewer (useZoomPan)
 * #photo-swipe (issue #192 PR C): ส่ง items = รูปในห้องที่ดูได้ (เรียงตามเวลา) → ปัดซ้าย/ขวา · ปุ่มลูกศร · ปุ่ม ← → บนคีย์บอร์ด · บอกตำแหน่ง 3/12
 * - ใช้เฉพาะรูปที่โหลดมาแล้ว (ไม่ยิงคำขอเพิ่ม) · โหลดล่วงหน้าแค่รูปติดกันข้างละ 1
 * - รูปขยับตามนิ้ว รูปข้างเคียงตามมา · รูปแรก/สุดท้าย = ฝืดแล้วเด้งกลับ (ไม่ปิดหน้า)
 * - ซูมอยู่ = ลากเลื่อนรูป ไม่เปลี่ยนรูป · ปัดลงยังปิด · ปัดกี่รูปก็ย้อนกลับครั้งเดียวกลับห้อง (ไม่เพิ่ม history ต่อรูป)
 * - รายการเปลี่ยนระหว่างดู (ข้อความ/รูปใหม่เข้า) = รูปที่ดูอยู่ไม่กระโดด (จำรูปด้วย key ไม่ใช่ลำดับ)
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
  /** คำแนะนำเมื่อมีรูปอื่นให้ปัด */
  hintNav?: string;
  open: string;
  prev?: string;
  next?: string;
  /** "{i}/{n}" */
  pos?: string;
};

/** key = ข้อความ:ไฟล์ (รูปเดียวกันส่งต่อเข้าห้องเดิม = คนละรายการ) · media = key ของไฟล์ */
export type PhotoItem = { key: string; src: string; alt?: string; media?: string };
/** รูปข้างเคียงห่างจากขอบจอ */
const GAP = 16;

export function PhotoViewer({
  src,
  alt,
  labels,
  onClose,
  items,
  startKey,
  gone,
}: {
  src: string;
  alt?: string;
  labels: PhotoLabels;
  onClose: () => void;
  items?: PhotoItem[];
  startKey?: string;
  /** id ข้อความที่ถูกลบแล้ว */
  gone?: Set<string>;
}) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // รูปที่ดูอยู่ (จำทั้งก้อน: ถ้ารูปนี้หายจากรายการระหว่างดู ยังแสดงต่อได้ ไม่กระโดด)
  const [cur, setCur] = useState<PhotoItem>(() => items?.find((x) => x.key === startKey) ?? { key: startKey ?? src, src, alt });
  const list = items ?? [];
  const idx = list.findIndex((x) => x.key === cur.key);
  const nav = idx >= 0 && list.length > 1;
  const go = (dir: 1 | -1) => {
    if (!nav) return;
    const next = list[idx + dir];
    if (!next) return;
    zoomTo(1);
    setCur(next);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const { view, handlers, drag, dragX, touching, zoomTo } = useZoomPan({
    onSwipeDown: onClose,
    onTapEmpty: onClose,
    onSwipeX: (d) => goRef.current(d),
  });
  const lastIdx = useRef(0);
  if (idx >= 0) lastIdx.current = idx;
  // รูปที่กำลังดูถูกลบ → ไปรูปข้างเคียง · ไม่เหลือรูป = ปิด (หายเพราะเหตุอื่น เช่น รายการโหลดใหม่ = แสดงต่อ ไม่กระโดด)
  const deleted = idx < 0 && !!gone?.has(cur.key.slice(0, cur.key.indexOf(":")));
  useEffect(() => {
    if (!deleted) return;
    const next = items?.[Math.min(lastIdx.current, items.length - 1)];
    if (next) setCur(next);
    else closeRef.current();
  }, [deleted, items]);
  // รูปก่อน/ปัจจุบัน/ถัดไป วางเรียงกัน (= โหลดล่วงหน้าข้างละ 1 ไม่โหลดทั้งห้อง) · ขยับพร้อมกันตามนิ้ว
  const slides: { item: PhotoItem; at: -1 | 0 | 1 }[] = [{ item: cur, at: 0 }];
  if (nav && list[idx - 1]) slides.unshift({ item: list[idx - 1], at: -1 });
  if (nav && list[idx + 1]) slides.push({ item: list[idx + 1], at: 1 });
  // ปลายแถว (หรือมีรูปเดียว) = ลากได้ฝืด ๆ แล้วเด้งกลับ
  const x = slides.some((s) => s.at === (dragX < 0 ? 1 : -1)) ? dragX : dragX * 0.3;
  useBackLayer(true, onClose);
  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.stopPropagation();
        e.preventDefault();
        // ทิศอ่านจากซ้ายไปขวา (ทุกภาษาของแอปเขียนซ้าย→ขวา): ขวา = รูปถัดไป (ใหม่กว่า)
        goRef.current(e.key === "ArrowRight" ? 1 : -1);
      }
    };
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
        data-key={cur.media ?? cur.key}
        style={
          drag
            ? { background: `rgba(0, 0, 0, ${Math.max(0.35, 1 - drag / 300)})` }
            : undefined
        }
        {...handlers}
      >
        {slides.map(({ item, at }) => (
          <img
            key={item.key}
            src={item.src}
            alt={at ? "" : (item.alt ?? "")}
            aria-hidden={at ? true : undefined}
            className={at ? "photo-side" : undefined}
            draggable={false}
            data-testid={at ? "photo-viewer-side" : "photo-viewer-img"}
            style={{
              transform: at
                ? `translateX(calc(${at * 100}vw + ${at * GAP + x}px))`
                : `translate(${view.x + x}px, ${view.y + drag}px) scale(${view.scale})`,
              transition: touching ? "none" : undefined,
            }}
          />
        ))}
        {nav && (
          <>
            <button
              type="button"
              className="ibtn photo-nav photo-prev"
              aria-label={labels.prev}
              title={labels.prev}
              data-testid="photo-prev"
              disabled={idx === 0}
              onClick={() => go(-1)}
            >
              <Icon name="chevron-left" />
            </button>
            <button
              type="button"
              className="ibtn photo-nav photo-next"
              aria-label={labels.next}
              title={labels.next}
              data-testid="photo-next"
              disabled={idx === list.length - 1}
              onClick={() => go(1)}
            >
              <Icon name="chevron-right" />
            </button>
          </>
        )}
        <div className="screen-viewer-bar">
          {nav ? (
            <span className="photo-pos" data-testid="photo-pos" aria-live="polite">
              {(labels.pos ?? "{i}/{n}").replace("{i}", String(idx + 1)).replace("{n}", String(list.length))}
            </span>
          ) : null}
          <span className="help">{(nav && labels.hintNav) || labels.hint}</span>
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
  gallery,
  galleryKey,
  gone,
}: {
  src: string;
  full?: string;
  alt?: string;
  labels: PhotoLabels;
  children?: ReactNode;
  className?: string;
  /** รูปอื่นในห้องเดียวกันที่ปัดไปดูได้ (#photo-swipe) · ไม่ส่ง = ดูรูปเดียว */
  gallery?: PhotoItem[];
  galleryKey?: string;
  gone?: Set<string>;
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
          items={gallery}
          startKey={galleryKey}
          gone={gone}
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
