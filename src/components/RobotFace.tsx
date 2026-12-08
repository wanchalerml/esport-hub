"use client";
/**
 * หัวหุ่นหน้าตรง (#esport-ai-robot-face · Kelvin 8 ธ.ค. 2569) — ครอปหัว+คอจากภาพเรนเดอร์จริงของ KOOL (ไม่มีตัว/แขน/ขา)
 * public/ai/robot-face.webp (294×318 · ~6 KB · ขยาย 3× จาก kool-robot-open docs/images/concept_final_render_v1.jpg · scripts/make-robot-face.py)
 * viewBox = ภาพที่ครอป 98×106 · ตาเดิมในภาพราว (34,48)/(63,48) → ปิดด้วยแผ่นสีหน้ากากแล้ววาดตา LED ตามโหมด
 * โหมดตา/แท็กอารมณ์ชุดเดียวกับหุ่นจริง (brain.py · EYE_MODES · RobotAvatar) → ใช้ซ้ำใน Super App Laos/จอหุ่นได้ทันที
 * ว่าง (blink) = กะพริบจังหวะสุ่ม 2–6 วิ · prefers-reduced-motion = ไม่กะพริบ/ไม่ขยับหัว (CSS .robot)
 */
import { useEffect, useRef } from "react";
import { Eyes, type EyeMode, type Gesture } from "./RobotAvatar";

const FACE = "/chat/ai/robot-face.webp";
const EYES_AT = "translate(-12 -7.2) scale(1.2)";

export function RobotFace({ mode = "blink", gesture = "breathe", height = 160, label, level }: { mode?: EyeMode; gesture?: Gesture; height?: number; label?: string; level?: number }) {
  const eyes = useRef<SVGGElement>(null);
  useEffect(() => {
    if (mode !== "blink" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let t = 0;
    const next = () => {
      t = window.setTimeout(() => {
        eyes.current?.setAttribute("data-blinking", "1");
        window.setTimeout(() => eyes.current?.removeAttribute("data-blinking"), 150);
        next();
      }, 2000 + Math.random() * 4000);
    };
    next();
    return () => window.clearTimeout(t);
  }, [mode]);
  return (
    <svg
      className="robot robot-face"
      data-eye={mode}
      data-gesture={gesture ?? undefined}
      height={height}
      width={Math.round((height * 98) / 106)}
      viewBox="0 0 98 106"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <filter id="rf-soft" x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur stdDeviation="0.9" />
        </filter>
      </defs>
      <g className="rb-all">
        <image href={FACE} x="0" y="0" width="98" height="106" />
        {/* ปิดตา LED เดิมในภาพ (ขอบฟุ้ง ไม่ให้เห็นเป็นแผ่นสี่เหลี่ยม) */}
        <rect x="23.5" y="43.5" width="49" height="8.5" rx="4" fill="#06090C" filter="url(#rf-soft)" />
        <g transform={EYES_AT}>
          <g ref={eyes} className="rb-face-eyes">
            <Eyes mode={mode} level={level} />
          </g>
        </g>
      </g>
    </svg>
  );
}
