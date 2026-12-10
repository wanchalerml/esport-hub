/** บรรทัดสถานะหัวห้อง (#room-header-fit): คำสั้น ห้ามตัดตัวเลข+หน่วย · ข้อความจาก i18n u.roomHead */
export type RoomHeadText = { min: string; hour: string; day: string; seen: string; group: string; online: string };

/** "5 นาที" / "3 ชม." / "2 วัน" — ปัดลง · ต่ำสุด 1 นาที */
export function shortAgo(at: number, now: number, t: Pick<RoomHeadText, "min" | "hour" | "day">): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 3600) return t.min.replace("{n}", String(Math.max(1, Math.floor(s / 60))));
  if (s < 86400) return t.hour.replace("{n}", String(Math.floor(s / 3600)));
  return t.day.replace("{n}", String(Math.floor(s / 86400)));
}

export type RoomStatus = { kind: "online"; text: string } | { kind: "text"; text: string; compact?: string };

/** สถานะ 1:1 / กลุ่ม → ข้อความเต็ม + แบบสั้น */
export function peerStatus(t: RoomHeadText & { onlineNow: string }, on: boolean, seenAt: number | null, now: number): RoomStatus | null {
  if (on) return { kind: "online", text: t.onlineNow };
  if (!seenAt) return null;
  const ago = shortAgo(seenAt, now, t);
  return { kind: "text", text: t.seen.replace("{t}", ago), compact: ago };
}
export function groupStatus(t: RoomHeadText, members: number, online: number): RoomStatus {
  return { kind: "text", text: t.group.replace("{n}", String(members)).replace("{m}", String(online)), compact: t.online.replace("{m}", String(online)) };
}

