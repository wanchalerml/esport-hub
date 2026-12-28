/** "10 นาทีที่แล้ว" ตามภาษา UI (Intl ไม่ต้อง hardcode ข้อความ) */
export function relTime(at: number, now: number, locale: string, style: "long" | "narrow" = "long"): string {
  const diff = Math.round((at - now) / 1000);
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style });
  const abs = Math.abs(diff);
  if (abs < 60) return f.format(Math.min(-1, Math.round(diff / 60)), "minute");
  if (abs < 3600) return f.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return f.format(Math.round(diff / 3600), "hour");
  return f.format(Math.round(diff / 86400), "day");
}
