import { CallSlot } from "./CallSlot";

/** skeleton ตอนโหลด (#esport-responsive) — ภาพนิ่ง ไม่มีแอนิเมชันวน (เครื่องสเปกต่ำ/ลดการเคลื่อนไหว) */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-row">
          <span className="sk sk-avatar" />
          <span className="sk-lines">
            <span className="sk sk-line" />
            <span className="sk sk-line short" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div className="chat sk-chat" aria-busy="true">
      <div className="app-top">
        <span className="sk sk-avatar" />
        <span className="sk sk-line" style={{ width: 120 }} />
      </div>
      <CallSlot />
      <div className="msgs">
        {[60, 40, 70, 30].map((w, i) => (
          <span key={i} className={i % 2 ? "sk sk-bubble mine" : "sk sk-bubble"} style={{ width: `${w}%` }} />
        ))}
      </div>
    </div>
  );
}
