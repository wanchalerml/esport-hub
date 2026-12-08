/**
 * หน้าแอดมิน AI (#esport-ai-avatar · #esport-ai-robot-image) — ภาพเรนเดอร์จริงจากแบบเปิดของ KOOLAB (docs CC BY-SA 4.0 · เครดิตใน /help · ไม่ใช้โลโก้)
 * เปลือกขาว + หน้ากากดำ + ตา LED (วาดทับ)
 * ตา 8 โหมดชุดเดียวกับหุ่นจริง (kool-robot ui/eyes · EYE_MODES): sleep blink listen think talk happy heart think_slow · สีหลัก #1F5BFF
 * + หน้าเฉพาะของแท็กใหม่ (#arena-kool-brain-tags-ok): sorry surprised confused — หุ่นจริงยัง map เป็น think_slow/happy/think ไปก่อน
 * ท่าทาง v1 (CSS ล้วน ไม่ใช้ three.js): breathe tilt nod shake wave + bow (sorry ก้มหัว) back (surprised ถอยเล็กน้อย) · prefers-reduced-motion = หยุดเคลื่อนไหว
 */
export type EyeMode = "sleep" | "blink" | "listen" | "think" | "talk" | "happy" | "heart" | "think_slow" | "sorry" | "surprised" | "confused";
export const EYE_MODES: EyeMode[] = ["sleep", "blink", "listen", "think", "talk", "happy", "heart", "think_slow", "sorry", "surprised", "confused"];
export type Gesture = "breathe" | "tilt" | "nod" | "shake" | "wave" | "bow" | "back" | null;

/** แท็กอารมณ์ 6 ตัวจากสมอง (ชุดเดียวกับหุ่น · ห้ามเพิ่มเอง) */
export const EMOTIONS = ["happy", "heart", "neutral", "sorry", "surprised", "confused"] as const;
export type Emotion = (typeof EMOTIONS)[number];
/** อารมณ์ → ท่าทาง: happy/heart โบก · sorry ก้มหัว · surprised ถอย · confused เอียงหัว · neutral พยักหน้า */
export function emotionGesture(e: Emotion | null | undefined): Exclude<Gesture, null> {
  return e === "happy" || e === "heart" ? "wave" : e === "sorry" ? "bow" : e === "surprised" ? "back" : e === "confused" ? "tilt" : "nod";
}
/** อารมณ์ → ตา (neutral = ไม่มีหน้าเฉพาะ) */
export function emotionEye(e: Emotion | null | undefined): EyeMode | null {
  return e && e !== "neutral" ? e : null;
}

const BLUE = "#1F5BFF";
const ORANGE = "#FF8A1F";
const PINK = "#FF4FA3";

/** level (0–1) = ระดับเสียงที่กำลังเล่นจริง → ตา talk ขยับตามเสียง (#esport-ai-voice) */
export function Eyes({ mode, level }: { mode: EyeMode; level?: number }) {
  // พิกัดบนหน้ากาก (กลาง 50,46) · ตาซ้าย x≈38 ขวา x≈62
  const c = mode === "think_slow" ? ORANGE : BLUE;
  switch (mode) {
    case "sleep":
      return (
        <g className="rb-eyes" stroke={c} strokeWidth="2.4" strokeLinecap="round" opacity=".55">
          <path d="M33 47h10M57 47h10" />
        </g>
      );
    case "happy":
      return (
        <g className="rb-eyes" stroke={c} strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M33 49q5-7 10 0M57 49q5-7 10 0" />
        </g>
      );
    case "sorry":
      // คิ้วตก (ด้านในยก) + ตาหรี่ต่ำ
      return (
        <g className="rb-eyes rb-sorry" fill={c} stroke={c} strokeWidth="2.2" strokeLinecap="round">
          <path d="M32 42l11-3M68 42l-11-3" fill="none" />
          <rect x="33" y="46" width="10" height="5" rx="2.5" stroke="none" />
          <rect x="57" y="46" width="10" height="5" rx="2.5" stroke="none" />
        </g>
      );
    case "surprised":
      // ตากลมโต + รูม่านตาเล็ก
      return (
        <g className="rb-eyes rb-pop" fill="none" stroke={c} strokeWidth="2.6">
          <circle cx="38" cy="46" r="6.5" />
          <circle cx="62" cy="46" r="6.5" />
          <circle cx="38" cy="46" r="2" fill={c} stroke="none" />
          <circle cx="62" cy="46" r="2" fill={c} stroke="none" />
        </g>
      );
    case "confused":
      // ตาไม่เท่ากัน: ซ้ายกลมโต ขวาหรี่เฉียง + คิ้วขวายก
      return (
        <g className="rb-eyes rb-confused" fill={c} stroke={c} strokeLinecap="round">
          <rect x="33" y="41" width="10" height="10" rx="3.5" stroke="none" />
          <path d="M57 48l10-3" strokeWidth="3" fill="none" />
          <path d="M57 39q5-3 10 0" strokeWidth="2" fill="none" />
        </g>
      );
    case "heart":
      return (
        <g className="rb-eyes rb-heart" fill={PINK}>
          {[38, 62].map((x) => (
            <path key={x} d={`M${x} 52c-5-3.5-7-6-7-8.5a3.5 3.5 0 0 1 7-1 3.5 3.5 0 0 1 7 1c0 2.5-2 5-7 8.5z`} />
          ))}
        </g>
      );
    case "think":
    case "think_slow":
      return (
        <g className={mode === "think" ? "rb-eyes rb-think" : "rb-eyes rb-slow"} fill={c}>
          <rect x="35" y="40" width="7" height="7" rx="2.5" />
          <rect x="59" y="40" width="7" height="7" rx="2.5" />
        </g>
      );
    case "listen":
      return (
        <g className="rb-eyes rb-listen" fill={c}>
          <rect x="32" y="40" width="11" height="12" rx="4" />
          <rect x="57" y="40" width="11" height="12" rx="4" />
        </g>
      );
    case "talk": {
      const st = level === undefined ? undefined : { transform: `scaleY(${(0.3 + Math.min(1, level) * 1.1).toFixed(2)})`, transformBox: "fill-box" as const, transformOrigin: "center" };
      return (
        <g className={level === undefined ? "rb-eyes rb-talk" : "rb-eyes rb-talk-live"} fill={c}>
          <rect x="33" y="42" width="10" height="8" rx="3" style={st} />
          <rect x="57" y="42" width="10" height="8" rx="3" style={st} />
        </g>
      );
    }
    default:
      return (
        <g className="rb-eyes rb-blink" fill={c}>
          <rect x="33" y="41" width="10" height="10" rx="3.5" />
          <rect x="57" y="41" width="10" height="10" rx="3.5" />
        </g>
      );
  }
}

/**
 * ภาพเรนเดอร์จริงของหุ่น (#esport-ai-robot-image · Kelvin 3 ธ.ค. 2569): kool-robot-open docs/images/concept_final_render_v1.jpg
 * หน้าตรง ตัดพื้นหลังแล้ว → public/ai/robot-full.webp (243×514 · ~11 KB) · ตา LED วาดทับบนหน้ากากดำของภาพจริง
 * ตาเดิมในภาพอยู่ที่ (106,36)/(135,36) → ปิดด้วยแผ่นสีหน้ากากแล้ววาดตาตามโหมด (สเกล 1.2 จากพิกัด 100×100 ของ Eyes)
 */
const IMG = "/chat/ai/robot-full.webp";
const IMG_W = 243;
const IMG_H = 514;
const EYES_AT = "translate(60.4 -19.2) scale(1.2)";

function RealEyes({ mode, level }: { mode: EyeMode; level?: number }) {
  return (
    <>
      <rect x="95" y="28" width="52" height="17" rx="7" fill="#0A0E13" />
      <g transform={EYES_AT}>
        <Eyes mode={mode} level={level} />
      </g>
    </>
  );
}

/** หัวหุ่น (รายชื่อแชท/หัวแชท): ครอปหัว/หน้ากากจากภาพจริงเป็นวงกลม */
export function RobotHead({ size = 40, mode = "blink", label }: { size?: number; mode?: EyeMode; label?: string }) {
  const id = `rh-${size}-${mode}`;
  return (
    <svg className="robot robot-head" data-eye={mode} width={size} height={size} viewBox="72 -8 98 98" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <clipPath id={id}>
          <circle cx="121" cy="41" r="49" />
        </clipPath>
      </defs>
      <circle cx="121" cy="41" r="49" fill="#E9EDF6" />
      <g clipPath={`url(#${id})`} className="rb-head">
        <image href={IMG} x="0" y="0" width={IMG_W} height={IMG_H} />
        <RealEyes mode={mode} />
      </g>
    </svg>
  );
}

/** ตัวเต็ม (เปิดแชทครั้งแรก/หน้าว่าง) — ท่าทางขยับทั้งภาพ (หายใจ/เอียง/พยักหน้า/ส่าย/โบก=เด้ง) ไม่แยกแขน */
export function RobotFull({ mode = "blink", gesture = "breathe", size = 160, label, level }: { mode?: EyeMode; gesture?: Gesture; size?: number; label?: string; level?: number }) {
  const w = Math.round((size * IMG_W) / IMG_H * 1.25);
  return (
    <svg className="robot robot-full" data-eye={mode} data-gesture={gesture ?? undefined} width={w} height={size * 1.25} viewBox={`0 0 ${IMG_W} ${IMG_H}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <g className="rb-all">
        <image href={IMG} x="0" y="0" width={IMG_W} height={IMG_H} />
        <RealEyes mode={mode} level={level} />
      </g>
    </svg>
  );
}

/** สถานะแชท → ตา (#esport-ai-avatar-tags): รอ = blink · ส่งแล้วรอ = think · ข้อความไหล = talk · แท็กจากสมอง (5 ตัวที่ไม่ใช่ neutral) = หน้าตามแท็ก · neutral = talk แล้วกลับ blink · ล่ม = think_slow */
export function eyeFor(state: "idle" | "typing" | "waiting" | "streaming" | "error" | "away", emotion?: Emotion | null): EyeMode {
  if (state === "error") return "think_slow";
  if (state === "away") return "sleep";
  if (state === "waiting") return "think";
  if (state === "typing") return "listen";
  return emotionEye(emotion) ?? (state === "streaming" ? "talk" : "blink");
}
