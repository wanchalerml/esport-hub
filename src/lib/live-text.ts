import type { UI } from "@/i18n/ui";

/** "เหลือ 1 ชม. 5 นาที" · เศษนาทีปัดขึ้น */
export function leftText(l: UI["live"], ms: number): string {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  const t = m < 60 ? l.min.replace("{n}", String(m)) : (m % 60 ? l.hourMin : l.hour).replace("{h}", String(Math.floor(m / 60))).replace("{m}", String(m % 60));
  return l.left.replace("{t}", t);
}
