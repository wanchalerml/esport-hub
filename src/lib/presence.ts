/** #presence-status: ออนไลน์ = แอปอยู่บนจอภายใน 2 นาที (last_seen_at แหล่งเดียว · เขียน ≤ 1 ครั้ง/60 วิ/คน) — ใช้ทั้ง server และ client */
export const ONLINE_MS = 2 * 60_000;
export const SEEN_WRITE_MS = 60_000;

export function isOnline(seen: number | null | undefined, now = Date.now()): boolean {
  return typeof seen === "number" && now - seen <= ONLINE_MS;
}
