"use client";
import { useBadge } from "@/lib/use-hub";

/** ตัวเลขยังไม่อ่านบนแท็บแชท (#esport-app-badge) */
export function ChatsCount({ label }: { label: string }) {
  const { total } = useBadge();
  if (!total) return null;
  return (
    <span className="tab-count" aria-label={`${total} ${label}`}>
      {total > 99 ? "99+" : total}
    </span>
  );
}
