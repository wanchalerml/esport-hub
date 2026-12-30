import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import { L } from "./L";

/** ภาพประกอบไทม์ไลน์ (#timeline-open): ใบโพสต์ยิ้ม + ลูกโป่งคำพูด · วาดเอง ใช้สีแบรนด์เดิม */
export function TimelineArt({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false" strokeLinecap="round" strokeLinejoin="round">
      <rect x="6" y="14" width="42" height="44" rx="13" fill="#14213D" />
      <rect x="11" y="19" width="32" height="25" rx="9" fill="#FFFFFF" />
      <circle cx="21" cy="30" r="2.4" fill="#14213D" />
      <circle cx="33" cy="30" r="2.4" fill="#14213D" />
      <path d="M22 36c1.6 2.4 8.4 2.4 10 0" stroke="#14213D" strokeWidth="2.6" />
      <path d="M14 51h14M35 51h5" stroke="#22D3EE" strokeWidth="4" />
      <path d="M41 4h11a8 8 0 0 1 8 8v4a8 8 0 0 1-8 8h-3l-6 5v-5.300a8 8 0 0 1-8-7.700v-4a8 8 0 0 1 6-8Z" fill="#FFC629" stroke="#FFFFFF" strokeWidth="2.500" />
      <path d="M47.500 9.500v9M43 14h9" stroke="#14213D" strokeWidth="3" />
    </svg>
  );
}

/** ทางเข้าไทม์ไลน์: card = บนสุดของหน้าเพื่อน · strip = แถบเตี้ยในรายการแชท (ไม่ดันแชทที่ปักหมุดตกจอ) */
export function TimelineEntry({ u, kind }: { u: UI; kind: "card" | "strip" }) {
  return (
    <L href="/timeline" className={`tl-entry tl-entry-${kind}`} data-testid={kind === "card" ? "timeline-link" : "timeline-strip"}>
      <TimelineArt size={kind === "card" ? 60 : 38} />
      <span className="grow">
        <strong>{u.timeline.title}</strong>
        <span>{u.timeline.entry}</span>
      </span>
      <Icon name="chevron-right" size={22} />
    </L>
  );
}
