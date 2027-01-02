"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";
import { getLine, lineReady, setBusy, subscribeLine, type CallHandle, type Line } from "@/lib/call-line";
import { getTray, subscribeTray } from "@/lib/rec-tray";
import { setChatRouter } from "@/lib/chat-go";
import { samePath } from "@/lib/nav-depth";
import { skipStaleCallStep } from "@/lib/use-call-back-guard";
import { onSlots, topSlot } from "./CallSlot";

/**
 * #call-stay: วางครั้งเดียวใน layout ราก (ไม่ถูกถอดเมื่อเปลี่ยนหน้าในแชท) → DirectCall วาดลง element เดียวที่ย้ายไปอยู่ใต้หัวของหน้าที่เปิดอยู่
 * ย้าย element ในรอบเดียวกัน (ถอด + ใส่ทันที) = เสียง/วิดีโอไม่หยุด (HTML: media หยุดเมื่อยังไม่อยู่ในหน้าหลังจบรอบเท่านั้น)
 */
export function CallHost() {
  const line = useSyncExternalStore(subscribeLine, getLine, () => null);
  const Tray = useSyncExternalStore(subscribeTray, getTray, () => null);
  const router = useRouter();
  const home = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setChatRouter(router);
    return () => setChatRouter(null);
  }, [router]);
  useEffect(() => skipStaleCallStep(), []);
  return (
    <>
      <div ref={home} className="call-home" />
      {line && <LineView key={line.key} line={line} home={home} />}
      {Tray && !line?.busy && <Tray />}
    </>
  );
}

function LineView({ line, home }: { line: Line; home: RefObject<HTMLDivElement | null> }) {
  const router = useRouter();
  const path = usePathname();
  const [el] = useState(() => {
    const d = document.createElement("div");
    d.className = "call-root";
    return d;
  });
  const [place, setPlace] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => stick());
    /** แถบใต้หัวแบบ sticky: ระยะบน = ขอบล่างของแถบ sticky ก่อนหน้า (หัว/แท็บบน) */
    const stick = () => {
      const s = el.parentElement;
      if (!s || !s.matches(".app > .call-slot")) return;
      let p = s.previousElementSibling as HTMLElement | null;
      while (p && !(p.offsetHeight && getComputedStyle(p).position === "sticky")) p = p.previousElementSibling as HTMLElement | null;
      s.style.top = p ? `${(parseFloat(getComputedStyle(p).top) || 0) + p.offsetHeight}px` : "";
    };
    const move = () => {
      const to = topSlot() ?? home.current;
      if (!to || el.parentElement === to) return;
      to.appendChild(el);
      ro.disconnect();
      if (to.matches(".app > .call-slot")) for (const x of to.parentElement!.children) if (x !== to && x.matches("header, nav")) ro.observe(x);
      stick();
      setPlace((n) => n + 1);
    };
    move();
    const off = onSlots(move);
    return () => {
      off();
      ro.disconnect();
      el.remove();
    };
  }, [el, home]);
  // effect ของลูก (DirectCall ฟัง bus) ทำก่อนตัวแม่ → ถึงตรงนี้รับข้อความได้แล้ว
  useEffect(() => lineReady(line.key), [line.key]);
  const here = samePath(path, `/c/${line.room}`);
  const roomPath = `/c/${encodeURIComponent(line.room)}`;
  const toRoom = useCallback(() => router.push(roomPath), [router, roomPath]);
  const onBusy = useCallback((v: boolean) => setBusy(line.key, v), [line.key]);
  const { Comp, handle } = line;
  return createPortal(
    <Comp
      ref={(h: CallHandle | null) => {
        handle.current = h;
      }}
      {...line.props}
      room={line.room}
      sendWs={line.send}
      bus={line.bus}
      onBusy={onBusy}
      leaveRef={line.leave}
      holdRef={line.held}
      here={here}
      toRoom={toRoom}
      place={place}
    />,
    el,
  );
}
