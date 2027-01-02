import type { ReactNode } from "react";
import type { UI } from "@/i18n/ui";
import { parsePreview, previewLabel, type PreviewKind } from "@/lib/chat-preview";

/**
 * #chat-list-icons (issue #271): แผ่นไอคอน 24px ในบรรทัดข้อความล่าสุด · รูปทรงจากใบสั่ง (วาดเอง) ขาว 2 โทนบนพื้นไล่สีตามชนิด
 * สีพื้น = .pv-<ชนิด> ใน globals.css · รายละเอียดในตัวไอคอนใช้สีเข้มของแผ่น (var(--pv))
 */
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const ART: Record<PreviewKind, ReactNode> = {
  voice: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" fill="#fff" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" {...line} stroke="#fff" strokeWidth="2.2" opacity=".75" />
    </>
  ),
  missed: (
    <>
      <path d="M4 15.5c4.8-4.3 11.2-4.3 16 0l-1.6 2.7c-.4.6-1.1.8-1.7.5l-2.3-1.1a1.3 1.3 0 0 1-.7-1.4l.2-1.2a9 9 0 0 0-3.8 0l.2 1.2c.1.6-.2 1.2-.7 1.4l-2.3 1.1c-.6.3-1.3.1-1.7-.5z" fill="#fff" />
      <path d="M7.5 4.5l4.5 4.3 5-4.8M7.3 8V4.3H11" {...line} stroke="#fff" strokeWidth="2.2" opacity=".8" />
    </>
  ),
  missedVideo: (
    <>
      <rect x="2.5" y="6" width="12.5" height="12" rx="3.5" fill="#fff" />
      <path d="M17 10.5l3.4-2.2c.5-.3 1.1 0 1.1.6v6.2c0 .6-.6.9-1.1.6L17 13.5z" fill="#fff" opacity=".7" />
      <path d="M6.7 10l4 4m0-4l-4 4" {...line} stroke="var(--pv)" strokeWidth="2" />
    </>
  ),
  photo: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="4" fill="#fff" opacity=".45" />
      <path d="M4 17l4.6-5 3.4 3.4 3-2.9 5 4.7a4 4 0 0 1-3 2.3H7a4 4 0 0 1-3-2.5z" fill="#fff" />
      <circle cx="15.8" cy="9" r="1.8" fill="#fff" />
    </>
  ),
  file: (
    <>
      <path d="M6 3h7l6 6v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V4a1 1 0 0 1 1-1z" fill="#fff" />
      <path d="M13 3l6 6h-4a2 2 0 0 1-2-2z" fill="var(--pv)" opacity=".55" />
      <path d="M8.5 13.5h6M8.5 17h4" {...line} stroke="var(--pv)" strokeWidth="1.8" />
    </>
  ),
  location: (
    <>
      <path d="M12 2.5a7 7 0 0 0-7 7c0 4.8 7 12 7 12s7-7.2 7-12a7 7 0 0 0-7-7z" fill="#fff" />
      <circle cx="12" cy="9.5" r="2.7" fill="var(--pv)" />
    </>
  ),
  live: (
    <>
      <path d="M12 2.5a7 7 0 0 0-7 7c0 4.8 7 12 7 12s7-7.2 7-12a7 7 0 0 0-7-7z" fill="#fff" />
      <path d="M9 11.5a4.2 4.2 0 0 1 0-4.5M15 11.5a4.2 4.2 0 0 0 0-4.5" {...line} stroke="var(--pv)" strokeWidth="1.6" />
      <circle cx="12" cy="9.3" r="1.5" fill="var(--pv)" />
    </>
  ),
  arrived: (
    <>
      <path d="M6 3v18" {...line} stroke="#fff" strokeWidth="2.4" />
      <path d="M7.5 4h10.2c.8 0 1.2.9.7 1.5L16 8.5l2.4 3c.5.6.1 1.5-.7 1.5H7.5z" fill="#fff" />
      <path d="M10 8.3l1.6 1.6 2.6-2.8" {...line} stroke="var(--pv)" strokeWidth="1.6" />
    </>
  ),
  contact: (
    <>
      <circle cx="12" cy="8" r="4.3" fill="#fff" />
      <path d="M4 20c.6-4.3 4-6.3 8-6.3s7.4 2 8 6.3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" fill="#fff" opacity=".7" />
    </>
  ),
  sticker: (
    <>
      <path d="M12 3a9 9 0 1 0 9 9l-9-9z" fill="#fff" />
      <path d="M12 3v5a4 4 0 0 0 4 4h5z" fill="#fff" opacity=".55" />
      <path d="M8 14.3c1 1.8 4 2.3 5.8.6" {...line} stroke="var(--pv)" strokeWidth="1.8" />
      <circle cx="8.5" cy="10.5" r="1.1" fill="var(--pv)" />
    </>
  ),
};
/** คลื่นเสียงนิ่ง 12 แท่ง = ของตกแต่ง (ไม่ใช่คลื่นจริงของเสียงนั้น) */
const WAVE = [5, 9, 13, 8, 15, 11, 6, 12, 16, 9, 12, 6];

export function PreviewLine({ u, text, mine }: { u: UI; text: string; mine: boolean }) {
  const p = parsePreview(text);
  if (p.kind === "text") return <>{p.text}</>;
  const missed = !mine && (p.kind === "missed" || p.kind === "missedVideo");
  return (
    <span className="pv" data-testid="row-kind" data-kind={p.kind}>
      <span className={`pv-tile pv-${p.kind}`} aria-hidden="true">
        <svg viewBox="0 0 24 24" width={16} height={16} focusable="false">
          {ART[p.kind]}
        </svg>
      </span>
      {p.kind === "voice" ? (
        <>
          <span className="sr-only">{u.msgReply.voice} </span>
          <svg className="pv-wave" viewBox="0 0 58 18" width={58} height={18} aria-hidden="true" focusable="false">
            {WAVE.map((h, i) => (
              <rect key={i} x={i * 5} y={9 - h / 2} width={3} height={h} rx={1.5} fill="currentColor" />
            ))}
          </svg>
          {p.detail}
        </>
      ) : (
        <span className={missed ? "pv-word missed" : "pv-word"}>{previewLabel(p, u, mine)}</span>
      )}
    </span>
  );
}

/** หมุดทรงเต็มเอียง 35° (#chat-list-icons) */
export function PinMark() {
  return (
    <svg className="row-pin" viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" focusable="false">
      <g transform="rotate(35 12 12)">
        <path d="M8 3h8v2l-1 1v5l3 3v2H6v-2l3-3V6L8 5z" fill="currentColor" />
        <path d="M12 16v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
