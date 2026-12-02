/**
 * หน้าแอดมิน AI (#esport-ai-avatar) — หุ่นจากแบบเปิดของ KOOLAB (docs CC BY-SA 4.0 · เครดิตใน /help)
 * วาดใหม่เป็น SVG เบา (ไม่ใช้รูป/โลโก้ KOOLAB): เปลือกขาว + หน้ากากดำ + ตา LED
 * ตา 8 โหมดชุดเดียวกับหุ่นจริง (kool-robot ui/eyes · EYE_MODES): sleep blink listen think talk happy heart think_slow · สีหลัก #1F5BFF
 * ท่าทาง v1 (CSS ล้วน ไม่ใช้ three.js): breathe tilt nod shake wave · prefers-reduced-motion = หยุดเคลื่อนไหว
 */
export type EyeMode = "sleep" | "blink" | "listen" | "think" | "talk" | "happy" | "heart" | "think_slow";
export const EYE_MODES: EyeMode[] = ["sleep", "blink", "listen", "think", "talk", "happy", "heart", "think_slow"];
export type Gesture = "breathe" | "tilt" | "nod" | "shake" | "wave" | null;

const BLUE = "#1F5BFF";
const ORANGE = "#FF8A1F";
const PINK = "#FF4FA3";

function Eyes({ mode }: { mode: EyeMode }) {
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
    case "talk":
      return (
        <g className="rb-eyes rb-talk" fill={c}>
          <rect x="33" y="42" width="10" height="8" rx="3" />
          <rect x="57" y="42" width="10" height="8" rx="3" />
        </g>
      );
    default:
      return (
        <g className="rb-eyes rb-blink" fill={c}>
          <rect x="33" y="41" width="10" height="10" rx="3.5" />
          <rect x="57" y="41" width="10" height="10" rx="3.5" />
        </g>
      );
  }
}

/** หัวหุ่น (รายชื่อแชท/หัวแชท) */
export function RobotHead({ size = 40, mode = "blink", label }: { size?: number; mode?: EyeMode; label?: string }) {
  return (
    <svg className="robot robot-head" data-eye={mode} width={size} height={size} viewBox="0 0 100 100" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle cx="50" cy="50" r="50" fill="#E9EDF6" />
      <g className="rb-head">
        <path d="M50 12c-21 0-33 15-33 35 0 18 10 33 33 33s33-15 33-33c0-20-12-35-33-35z" fill="#fff" stroke="#C9D0DE" strokeWidth="1.5" />
        <path d="M50 24c-16 0-25 10-25 23 0 12 8 21 25 21s25-9 25-21c0-13-9-23-25-23z" fill="#0B0E16" />
        <path d="M33 31c5-4 11-5 17-5" stroke="#2A3146" strokeWidth="2" strokeLinecap="round" fill="none" />
        <Eyes mode={mode} />
      </g>
    </svg>
  );
}

/** ตัวเต็ม (เปิดแชทครั้งแรก/หน้าว่าง) — แยกหัว/แขน/ลำตัวเพื่อทำท่าทาง */
export function RobotFull({ mode = "blink", gesture = "breathe", size = 160, label }: { mode?: EyeMode; gesture?: Gesture; size?: number; label?: string }) {
  return (
    <svg className="robot robot-full" data-eye={mode} data-gesture={gesture ?? undefined} width={size} height={size * 1.25} viewBox="0 0 160 200" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <ellipse cx="80" cy="192" rx="40" ry="5" fill="rgba(0,0,0,.18)" />
      <g className="rb-body">
        {/* ขา + ล้อ */}
        <rect x="62" y="150" width="12" height="34" rx="6" fill="#fff" stroke="#C9D0DE" />
        <rect x="86" y="150" width="12" height="34" rx="6" fill="#fff" stroke="#C9D0DE" />
        <circle cx="68" cy="186" r="5" fill="#2A3146" />
        <circle cx="92" cy="186" r="5" fill="#2A3146" />
        {/* แขนซ้าย */}
        <g className="rb-arm-l">
          <rect x="34" y="96" width="12" height="46" rx="6" fill="#fff" stroke="#C9D0DE" />
          <circle cx="40" cy="98" r="7" fill="#8A93A8" />
        </g>
        {/* ลำตัว + จออก */}
        <path d="M50 92c0-6 5-10 11-10h38c6 0 11 4 11 10v46c0 8-6 14-14 14H64c-8 0-14-6-14-14z" fill="#fff" stroke="#C9D0DE" strokeWidth="1.5" />
        <rect x="63" y="98" width="34" height="22" rx="3" fill={BLUE} opacity=".9" />
        <rect x="68" y="106" width="24" height="3" rx="1.5" fill="#fff" opacity=".8" />
        <rect x="72" y="112" width="16" height="2" rx="1" fill="#fff" opacity=".5" />
        <rect x="66" y="132" width="28" height="6" rx="3" fill="#E1E6F0" />
        {/* แขนขวา (โบกมือ) */}
        <g className="rb-arm-r">
          <rect x="114" y="96" width="12" height="46" rx="6" fill="#fff" stroke="#C9D0DE" />
          <circle cx="120" cy="98" r="7" fill="#8A93A8" />
        </g>
        {/* คอ + หัว */}
        <rect x="72" y="74" width="16" height="10" rx="3" fill="#8A93A8" />
        <g className="rb-head">
          <g transform="translate(30 0)">
            <path d="M50 8c-21 0-33 15-33 35 0 18 10 33 33 33s33-15 33-33c0-20-12-35-33-35z" fill="#fff" stroke="#C9D0DE" strokeWidth="1.5" />
            <path d="M50 20c-16 0-25 10-25 23 0 12 8 21 25 21s25-9 25-21c0-13-9-23-25-23z" fill="#0B0E16" />
            <path d="M33 27c5-4 11-5 17-5" stroke="#2A3146" strokeWidth="2" strokeLinecap="round" fill="none" />
            <g transform="translate(0 -4)">
              <Eyes mode={mode} />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

/** สถานะแชท → ตา (#esport-ai-avatar-tags): รอ = blink · ส่งแล้วรอ = think · ข้อความไหล = talk · แท็กจากสมอง = happy/heart · neutral = talk แล้วกลับ blink · ล่ม = think_slow */
export function eyeFor(state: "idle" | "typing" | "waiting" | "streaming" | "error" | "away", emotion?: "happy" | "heart" | "neutral" | null): EyeMode {
  if (state === "error") return "think_slow";
  if (state === "away") return "sleep";
  if (state === "waiting") return "think";
  if (state === "typing") return "listen";
  if (state === "streaming") return emotion === "happy" ? "happy" : emotion === "heart" ? "heart" : "talk";
  if (emotion === "happy" || emotion === "heart") return emotion;
  return "blink";
}
