"use client";
/**
 * หัวห้องแชท (#room-header-fit): รูป + ชื่อ (1 บรรทัด …) + บรรทัดสถานะ (ห้ามตัด ห้าม …)
 * - บรรทัดสถานะยาวเกินช่อง = เปลี่ยนเป็นแบบสั้น (compact) แทนการตัดตัวเลข/หน่วย
 * - แตะรูป/ชื่อ = เปิดโปรไฟล์ (href) หรือข้อมูลกลุ่ม (onOpen)
 * ใช้ทั้งห้องคน (ChatRoomClient) และห้อง AI (/support)
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { L } from "./L";
import type { RoomStatus } from "@/lib/room-status";
export { groupStatus, peerStatus, shortAgo, type RoomStatus } from "@/lib/room-status";

/** bare = ไม่ห่อ h1 (ใช้ใน AppShell ที่มี h1 อยู่แล้ว → ส่ง titleClassName="room-head") */
export function RoomHead({ title, avatar, status, href, onOpen, openLabel, extra, bare, testId = "room-head-open" }: { title: string; avatar?: ReactNode; status: RoomStatus | null; href?: string; onOpen?: () => void; openLabel?: string; extra?: ReactNode; bare?: boolean; testId?: string }) {
  const line = useRef<HTMLSpanElement | null>(null);
  const [compact, setCompact] = useState(false);
  const text = status ? (compact && status.kind === "text" && status.compact ? status.compact : status.text) : "";
  // วัดจริงหลังวาด: ล้น = ใช้แบบสั้น (เปลี่ยนข้อความ/ขนาดจอ = วัดใหม่)
  useLayoutEffect(() => {
    setCompact(false);
  }, [status?.text]);
  useLayoutEffect(() => {
    const el = line.current;
    if (!el || compact) return;
    const check = () => el.scrollWidth > el.clientWidth + 1 && setCompact(true);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => (setCompact(false), requestAnimationFrame(check))) : null;
    ro?.observe(el.parentElement ?? el);
    return () => ro?.disconnect();
  }, [compact, text]);
  const body = (
    <>
      {avatar && <span className="room-head-av">{avatar}</span>}
      <span className="room-head-text">
        <span className="room-head-name" data-testid="room-name">{title}</span>
        {status && (
          <span className="room-head-status" ref={line} data-testid="room-status" data-kind={status.kind} data-compact={compact || undefined}>
            {status.kind === "online" && <span className="room-head-dot" aria-hidden />}
            {text}
          </span>
        )}
      </span>
      {extra}
    </>
  );
  const hit = href ? (
    <L href={href} className="room-head-hit" data-testid={testId}>{body}</L>
  ) : onOpen ? (
    <button type="button" className="room-head-hit" onClick={onOpen} aria-label={openLabel ? `${title} · ${openLabel}` : undefined} title={openLabel} data-testid={testId}>
      {body}
    </button>
  ) : (
    <span className="room-head-hit">{body}</span>
  );
  return bare ? hit : <h1 className="app-title room-head">{hit}</h1>;
}
