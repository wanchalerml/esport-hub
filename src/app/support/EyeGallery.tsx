import { EYE_MODES, RobotFull, RobotHead, type Gesture } from "@/components/RobotAvatar";
import { RobotFace } from "@/components/RobotFace";

const GESTURES: Exclude<Gesture, null>[] = ["breathe", "tilt", "nod", "shake", "wave"];

/** ตัวอย่างตา 8 โหมด + ท่าทาง 5 แบบ (#esport-ai-avatar) — ชื่อโหมดเป็นชื่อเทคนิคชุดเดียวกับหุ่น (ไม่แปล) */
export function EyeGallery() {
  return (
    <div className="stack">
      <section className="eye-grid" data-testid="eye-grid">
        {EYE_MODES.map((m) => (
          <figure key={m} data-eye={m}>
            <RobotHead size={72} mode={m} />
            <figcaption>{m}</figcaption>
          </figure>
        ))}
      </section>
      {/* หัวหุ่นหน้าตรง (#esport-ai-robot-face) ทุกโหมดตา */}
      <section className="eye-grid" data-testid="face-grid">
        {EYE_MODES.map((m) => (
          <figure key={m} data-face={m}>
            <RobotFace height={120} mode={m} gesture={null} />
            <figcaption>{m}</figcaption>
          </figure>
        ))}
      </section>
      <section className="eye-grid" data-testid="gesture-grid">
        {GESTURES.map((g) => (
          <figure key={g} data-gesture={g}>
            <RobotFull size={96} gesture={g} mode={g === "wave" ? "happy" : g === "tilt" ? "think" : g === "shake" ? "think_slow" : "blink"} />
            <figcaption>{g}</figcaption>
          </figure>
        ))}
      </section>
    </div>
  );
}
