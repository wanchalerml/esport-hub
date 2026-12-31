"use client";
import { useEffect, useRef, useState } from "react";
import type { StickerPack } from "@/server/services/stickers";

export type Sticker = StickerPack["stickers"][number];

/** สติกเกอร์ 3D มีคำในภาพ → แสดงใหญ่กว่าแบบเดิมให้อ่านออก */
export const is3d = (s: Sticker) => s.id.startsWith("stk-3d-");

export const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * สติกเกอร์ในข้อความ (#esport-anim-stickers): เริ่มเล่นเมื่อเลื่อนมาอยู่บนจอ (IntersectionObserver)
 * ไฟล์เล่น 3 รอบแล้วหยุดเอง · แตะเพื่อเล่นใหม่ · ลดการเคลื่อนไหว = ภาพนิ่ง
 */
export function StickerImg({ s, label }: { s: Sticker; label: string }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [play, setPlay] = useState(0); // 0 = ยังไม่เคยอยู่บนจอ (ภาพนิ่ง)
  useEffect(() => {
    if (!s.animated || reduced()) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setPlay(1);
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setPlay((p) => p || 1);
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [s.animated]);
  if (!s.animated) return <img className="stk" src={s.url} alt={s.name} loading="lazy" />;
  // ?p=n = ไฟล์ static เดิม แต่ไทม์ไลน์ใหม่ (เล่นใหม่ตั้งแต่ต้น)
  const src = play ? `${s.url}?p=${play}` : s.still;
  return (
    <button
      ref={ref}
      type="button"
      className="stk-play"
      aria-label={`${s.name} · ${label}`}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        if (!reduced()) setPlay((p) => p + 1);
      }}
    >
      <img key={src} className={is3d(s) ? "stk stk-3d" : "stk"} src={src} alt={s.name} width={is3d(s) ? 128 : 96} height={is3d(s) ? 128 : 96} />
    </button>
  );
}
