import { EMOTIONS, EYE_MODES, RobotFull, RobotHead, emotionEye, emotionGesture, type Gesture } from "@/components/RobotAvatar";
import { RobotFace } from "@/components/RobotFace";
import { IxzyFace, IxzyHead } from "@/components/IxzyFace";

const GESTURES: Exclude<Gesture, null>[] = ["breathe", "tilt", "nod", "shake", "wave", "bow", "back"];

/**
 * ตัวอย่างสีหน้า/ท่าทาง (#esport-ai-avatar · #arena-kool-brain-tags-ok) — /support?preview=eyes
 * แถวแรก = แท็กอารมณ์ 6 ตัวจากสมอง (หน้า + ท่าทางที่ใช้จริง) · ตามด้วยตาทุกโหมดและท่าทางทั้งหมด
 * ชื่อเป็นชื่อเทคนิคชุดเดียวกับหุ่น (ไม่แปล)
 */
export function EyeGallery() {
  return (
    <div className="stack">
      <section className="eye-grid" data-testid="emotion-grid">
        {EMOTIONS.map((e) => (
          <figure key={e} data-emotion={e}>
            <RobotFull size={96} mode={emotionEye(e) ?? "talk"} gesture={emotionGesture(e)} />
            <figcaption>
              &lt;{e}&gt; · {emotionGesture(e)}
            </figcaption>
          </figure>
        ))}
      </section>
      <section className="eye-grid" data-testid="eye-grid">
        {EYE_MODES.map((m) => (
          <figure key={m} data-eye={m}>
            <RobotHead size={72} mode={m} />
            <figcaption>{m}</figcaption>
          </figure>
        ))}
      </section>
      {/* อิ๊กซี่ (#ixzy-assistant) ที่ผู้ใช้เห็นจริง: ตัวเต็ม + ครอปหน้า 48 px ทุกโหมด */}
      <section className="eye-grid" data-testid="ixzy-grid">
        {EYE_MODES.map((m) => (
          <figure key={m} data-ixzy={m}>
            <IxzyFace height={120} mode={m} gesture={null} level={m === "talk" ? 0.7 : undefined} />
            <IxzyHead size={48} mode={m} />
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
            <RobotFull size={96} gesture={g} mode={g === "wave" ? "happy" : g === "tilt" ? "confused" : g === "shake" ? "think_slow" : g === "bow" ? "sorry" : g === "back" ? "surprised" : "blink"} />
            <figcaption>{g}</figcaption>
          </figure>
        ))}
      </section>
    </div>
  );
}
