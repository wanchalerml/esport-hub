"use client";
/**
 * อิ๊กซี่ (#ixzy-assistant · issue #267) — หน้าของน้อง AaiixZ แทนหัวหุ่น · props ชุดเดียวกับ RobotFace
 * ตัว = ภาพปั้นจากต้นแบบ (สาขา claude/ixzy-assets · design/ixzy/src/mascot.py ท่า wave ไม่เรียกตาและปาก) ห้ามวาดเอง/แก้สี
 * ตาและปาก = ทรงเดียวกับ face() ในต้นแบบ วาดทับเป็น SVG · หน่วย viewBox = หน่วยของต้นแบบ (ตาที่ 64±13, 66 · ปากที่ 64, 76)
 */
import { useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ixzySeason, seasonHidden, type Season } from "@/lib/ixzy-season";
import { useRandomBlink } from "@/lib/use-random-blink";
import type { EyeMode, Gesture } from "./RobotAvatar";

const BODY = { href: "/chat/ai/ixzy-body.webp", x: 19.86, y: 0.12, w: 91.27, h: 106.16 };
const SMALL = "/chat/ai/ixzy-body-sm.webp"; // กว้าง 144 px = 48 px ที่จอ 3x
/** #ixzy-season: กรอบ 128×128 ของชุดเทศกาลเทียบกับตัวในหน่วยนี้ (วัดจากการซ้อนภาพต้นแบบ 512 px กับ ixzy-body.webp) */
const DRESS = { x: 3.24, y: -0.29, s: 121.7 };
/** ล่างสุดของของประกอบที่ยื่นเลยเท้า → ขยายกรอบเฉพาะชุดนั้น (ตัวเล็กลงไม่เกิน ~10%) */
const DRESS_BOTTOM: Partial<Record<Season, number>> = { cny: 114.6, xmas: 114.6, halloween: 109.4, loykrathong: 118.4 };
const noSub = () => () => {};
const [LEFT, RIGHT, EYE_Y] = [51, 77, 66];
// สีที่ได้จากภาพปั้นจริง (หมึก #2B1836 · ปาก #8E1F41 · ลิ้น #FF7E97 หลังโดนแสง)
const [INK_TOP, INK, MOUTH, TONGUE, HEART] = ["#574D5E", "#3F3349", "#9D3F58", "#F17A95", "#FF3D74"];

/** ตากลม + แสงในตา 2 จุด · s = ขนาด · up = มองขึ้น (เลื่อนตาและแสง) */
function Dot({ x, ink, s = 1, up = 0 }: { x: number; ink: string; s?: number; up?: number }) {
  return (
    <g transform={`translate(${x} ${EYE_Y - up}) scale(${s})`}>
      <ellipse rx="4.75" ry="5.8" fill={ink} />
      <ellipse cx="1.6" cy={-2.5 - up * 0.15} rx="1.9" ry="2.1" fill="#fff" />
      <circle cx="-1.6" cy={2.5 - up * 0.6} r=".95" fill="#fff" />
    </g>
  );
}
const both = (f: (x: number, side: 1 | -1) => ReactNode) => (
  <>
    {f(LEFT, -1)}
    {f(RIGHT, 1)}
  </>
);
const Line = ({ d, w = 3.3 }: { d: string; w?: number }) => <path d={d} fill="none" stroke={INK} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />;

const SMILE = <Line d="M58.3 76Q64 85.5 69.7 76" />;
const SMILE_S = <Line d="M60.6 76.6Q64 81.6 67.4 76.6" w={2.9} />;
function Open({ level, talk, clip }: { level?: number; talk?: boolean; clip: string }) {
  const style = level === undefined ? undefined : { transform: `scaleY(${(0.22 + Math.min(1, Math.max(0, level)) * 0.88).toFixed(2)})` };
  return (
    <g className={talk ? (level === undefined ? "ix-talk" : "ix-talk-live") : undefined} style={style}>
      <clipPath id={clip}>
        <path d="M56.4 74.1h15.2a7.6 10.4 0 0 1-15.2 0z" />
      </clipPath>
      <path d="M56.4 74.1h15.2a7.6 10.4 0 0 1-15.2 0z" fill={MOUTH} />
      <ellipse cx="64" cy="81.4" rx="4.4" ry="2.7" fill={TONGUE} clipPath={`url(#${clip})`} />
    </g>
  );
}

function face(mode: EyeMode, ink: string, clip: string, level?: number): [eyes: ReactNode, mouth: ReactNode] {
  const dots = (s?: number, up?: number) => both((x) => <Dot x={x} ink={ink} s={s} up={up} />);
  switch (mode) {
    case "happy":
      return [both((x) => <Line d={`M${x - 5.7} 68.4Q${x} 54.2 ${x + 5.7} 68.4`} w={3.6} />), <Open key="m" talk={level !== undefined} clip={clip} level={level} />];
    case "heart":
      return [both((x) => <path transform={`translate(${x} ${EYE_Y})`} d="M0 6.8C-12.4-.4-6.8-8.9 0-2.5 6.8-8.9 12.4-.4 0 6.8z" fill={HEART} />), <Open key="m" talk={level !== undefined} clip={clip} level={level} />];
    case "sleep":
      return [both((x) => <Line d={`M${x - 5.7} 65Q${x} 75.4 ${x + 5.7} 65`} w={3.4} />), SMILE_S];
    case "listen":
      return [dots(1.22), SMILE];
    case "think":
      return [dots(1, 3.2), <Line key="m" d="M61 78h6.4" w={2.9} />];
    case "think_slow":
      return [dots(1, 3.2), <Line key="m" d="M58.6 78.6q2.7-2.6 5.4 0t5.4 0" w={2.9} />];
    case "sorry":
      return [
        <>
          {both((x, d) => <Line d={`M${x - 4.5 * d} 54.2L${x + 4.8 * d} 57.2`} w={2.7} />)}
          {dots(0.9)}
        </>,
        <Line key="m" d="M60.8 80.6Q64 75 67.2 80.6" w={2.9} />,
      ];
    case "surprised":
      return [dots(1.28), <ellipse key="m" cx="64" cy="79.4" rx="3.4" ry="4.2" fill={MOUTH} />];
    case "confused":
      return [
        <>
          <Dot x={LEFT} ink={ink} s={1.2} />
          <Dot x={RIGHT} ink={ink} s={0.72} />
          <Line d="M72.2 57.4Q77 52.6 81.8 56" w={2.7} />
        </>,
        <Line key="m" d="M58.8 79.4L69 76.8" w={2.9} />,
      ];
    case "talk":
      return [dots(), <Open key="m" talk clip={clip} level={level} />];
    default:
      return [dots(), SMILE];
  }
}

const EYE_CLASS: Partial<Record<EyeMode, string>> = { blink: "rb-blink", think: "ix-look", think_slow: "ix-look ix-slow", heart: "rb-heart", surprised: "rb-pop" };

function Face({ mode, level }: { mode: EyeMode; level?: number }) {
  const id = useId();
  const eyesRef = useRef<SVGGElement>(null);
  useRandomBlink(eyesRef, mode === "blink");
  const [eyes, mouth] = face(mode, `url(#${id}i)`, `${id}m`, level);
  return (
    <>
      <linearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={INK_TOP} />
        <stop offset=".45" stopColor={INK} />
      </linearGradient>
      <g ref={eyesRef} className="rb-face-eyes">
        <g className={`rb-eyes ${EYE_CLASS[mode] ?? ""}`}>{eyes}</g>
      </g>
      <g className="ix-mouth">{mouth}</g>
    </>
  );
}

/** ตัวเต็ม (หัวห้องผู้ช่วย · จอทักทาย · วิดีโอคอล) · ใส่ชุดเทศกาลเองตามวันที่เวลาไทย (season = บังคับชุด, null = ไม่ใส่) */
export function IxzyFace({ mode = "blink", gesture = "breathe", height = 160, label, level, season }: { mode?: EyeMode; gesture?: Gesture; height?: number; label?: string; level?: number; season?: Season | null }) {
  const auto = useSyncExternalStore(noSub, () => ixzySeason(Date.now()), () => null);
  const [broken, setBroken] = useState<Season | null>(null); // ภาพโหลดไม่ขึ้น = ตัวปกติ
  const want = season === undefined ? auto : season;
  const wear = want && want !== broken ? want : null;
  const box = wear ? { x: DRESS.x - 0.5, y: BODY.y, w: DRESS.s + 1, h: (DRESS_BOTTOM[wear] ?? BODY.y + BODY.h) - BODY.y } : BODY;
  return (
    <svg
      className="robot robot-face ixzy-face"
      data-eye={mode}
      data-season={wear ?? undefined}
      data-gesture={gesture ?? undefined}
      height={height}
      width={Math.round((height * box.w) / box.h)}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <g className="rb-all">
        <image href={BODY.href} x={BODY.x} y={BODY.y} width={BODY.w} height={BODY.h} />
        {wear && !seasonHidden(wear, mode) && <image className="ix-dress" href={`/chat/ai/season/${wear}.webp`} x={DRESS.x} y={DRESS.y} width={DRESS.s} height={DRESS.s} onError={() => setBroken(wear)} />}
        <Face mode={mode} level={level} />
      </g>
    </svg>
  );
}

/** ตัวเล็กเต็มตัว 48×56 px (#ixzy-full): แถวรายการแชท · ตั้งค่าผู้ช่วย · แอดมิน — ไม่ครอป ไม่มีวงกลม · ภาพย่อจากไฟล์เดียวกับตัวใหญ่ */
export function IxzySmall({ mode = "blink", label }: { mode?: EyeMode; label?: string }) {
  return (
    <svg className="robot robot-face ixzy-small" data-eye={mode} width={48} height={56} viewBox={`${BODY.x} ${BODY.y} ${BODY.w} ${BODY.h}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <image href={SMALL} x={BODY.x} y={BODY.y} width={BODY.w} height={BODY.h} />
      <Face mode={mode} />
    </svg>
  );
}
