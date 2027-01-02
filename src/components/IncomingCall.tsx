"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { UI } from "@/i18n/ui";
import { csrfToken } from "@/lib/api";
import { startRinging, stopRinging, unlockAudio, ringPrefs } from "@/lib/ring";
import { useHub, useHubConnected } from "@/lib/use-hub";
import { useCallText } from "@/lib/call-text-size";
import { Avatar } from "./Avatar";
import { CallActions } from "./CallActions";
import { CallScene } from "./CallScene";
import { Icon } from "./Icon";
import { PHONE_ICON, VIDEO_ICON } from "@/lib/icon-style";
import { SpeakerButton } from "./SpeakerButton";
import { hideArenaNav } from "@/lib/arena-nav-hide";
import { withBase } from "@/lib/base-path";
import { busyElsewhere, release } from "@/lib/call-line";
import { announceIncomingCall, backSettled } from "@/lib/back-layers";

type Ring = { room: string; callId: string; name: string | null; avatar: string | null; video: boolean; group: boolean };
const POLL_MS = 15_000;
const MAX_RING_MS = 45_000;

/**
 * สายเข้าเต็มจอทุกหน้าในแอป (#esport-realtime + #esport-ring-groupcall)
 * - event "ring" จาก UserHub (ทันที) · realtime หลุด = ถาม /api/calls/incoming ทุก 15 วิ (สำรอง)
 * - เสียงเรียก + สั่น (ปิดได้/ห้ามรบกวน ในตั้งค่า) · หยุดทันทีเมื่อรับ/ปฏิเสธ/วาง/หมดเวลา/รับจากเครื่องอื่น
 * - รับ = เปิดห้องแล้วรับสายอัตโนมัติ (?answer=) · ปฏิเสธ = ไม่ต้องเปิดห้อง
 * - ห้องที่เปิดอยู่แล้ว: หน้าห้องแสดงสายเข้าเอง (ไม่ซ้อนสองจอ)
 */
export function IncomingCall({ u }: { u: UI }) {
  const router = useRouter();
  const [ring, setRing] = useState<Ring | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useHubConnected();
  const [textSize] = useCallText();

  useEffect(() => unlockAudio(), []);
  const here = (room: string) => typeof location !== "undefined" && decodeURIComponent(location.pathname) === withBase(`/c/${room}`);
  const show = (r: Ring) => {
    if (here(r.room) && (r.group || !busyElsewhere(r.room))) return; // #call-stay: ห้องนี้เปิดอยู่แต่ติดสายห้องอื่น = ห้องไม่ได้แสดงสายเข้าเอง
    setRing(r);
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setRing(null), MAX_RING_MS);
  };
  useEffect(() => {
    if (ring) startRinging(u.incomingCallFrom.replace("{name}", ring.name ?? "?"));
    else stopRinging();
    return () => stopRinging();
  }, [ring]); // eslint-disable-line react-hooks/exhaustive-deps
  // #arena-nav-chat: จอสายเข้าเต็มจอ = ซ่อนแถบล่าง Super Apps
  useEffect(() => (ring ? hideArenaNav() : undefined), [ring]);
  // #photo-viewer-fix1: ปิดหน้าดูรูป/ดูจอที่ทับอยู่ ให้จอนี้อยู่บนสุด
  useEffect(() => {
    if (ring) announceIncomingCall();
  }, [ring?.callId]); // eslint-disable-line react-hooks/exhaustive-deps

  useHub((ev) => {
    if (ev.t !== "call") return;
    if (ev.action === "ring") show({ room: ev.room, callId: ev.callId, name: ev.name, avatar: ev.avatar ?? null, video: ev.video, group: ev.group });
    else setRing((r) => (r && r.callId === ev.callId ? null : r));
  });

  // สำรองตอน realtime หลุด (เครื่องที่ยังไม่เปิดแจ้งเตือน)
  useEffect(() => {
    if (live) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stop) return;
      const pushOn = typeof Notification !== "undefined" && Notification.permission === "granted" && !!navigator.serviceWorker?.controller;
      if (document.visibilityState === "visible" && !pushOn) {
        try {
          const r = await fetch("/chat/api/calls/incoming", { cache: "no-store" });
          if (r.status === 401 || r.status === 403) return;
          if (r.ok) {
            const c = ((await r.json()) as { calls: { room: string; call_id: string; video: number; name: string | null; avatar_url: string | null }[] }).calls[0];
            if (c) show({ room: c.room, callId: c.call_id, name: c.name, avatar: c.avatar_url, video: !!c.video, group: false });
          }
        } catch {
          // ออฟไลน์
        }
      }
      t = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ring) return null;
  const quiet = ringPrefs().dnd;
  const decline = async () => {
    const r = ring;
    setRing(null);
    await fetch("/chat/api/calls/decline", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
      body: JSON.stringify({ room: r.room, callId: r.callId }),
    }).catch(() => {});
  };
  const accept = async () => {
    const r = ring;
    setRing(null);
    // รอขั้น history ของรูปที่เพิ่งปิดถอยให้จบก่อน ไม่งั้น back มาดึงหน้าสายที่เพิ่งเปิดทิ้ง
    await backSettled();
    // #call-stay: คุยสายอื่นอยู่ = วางสายนั้นก่อน แล้วค่อยรับสายใหม่
    if (busyElsewhere(r.room)) release(r.group ? null : r.callId);
    if (here(r.room)) return;
    router.push(r.group ? `/c/${encodeURIComponent(r.room)}?join=voice` : `/c/${encodeURIComponent(r.room)}?answer=${encodeURIComponent(r.callId)}`);
  };
  if (quiet) {
    return (
      <div className="incoming-call" role="alertdialog" aria-label={u.incomingCall}>
        <Icon name={ring.video ? VIDEO_ICON : PHONE_ICON} size={24} />
        <span className="grow">{u.incomingCallFrom.replace("{name}", ring.name ?? "?")}</span>
        <button type="button" className="btn btn-primary" onClick={() => void accept()}>{u.openToAnswer}</button>
      </div>
    );
  }
  return (
    <div className="ring-screen call-ui" data-text={textSize} role="alertdialog" aria-modal="true" aria-label={u.incomingCall}>
      <div className="call-main">
        <div className="ring-center call-center">
          <CallScene mood="ring">
            <Avatar name={ring.name ?? "?"} src={ring.group ? null : ring.avatar} size={112} />
          </CallScene>
          <h2>{ring.name ?? "?"}</h2>
          <p>{ring.group ? u.incomingGroupCall : ring.video ? u.incomingVideo : u.incomingCall}</p>
        </div>
      </div>
      <div className="call-bottom">
        <CallActions ringing>
          <SpeakerButton key={ring.callId} u={u} ring={ring.group ? ring.room : ring.callId} />
          <button type="button" className="call-btn end" onClick={() => void decline()}>
            <span className="cb-ic"><Icon name="phone-off" /></span>
            <span className="cb-tx">{u.decline}</span>
          </button>
          <button type="button" className="call-btn ok" onClick={() => void accept()}>
            <span className="cb-ic"><Icon name={ring.video ? VIDEO_ICON : PHONE_ICON} /></span>
            <span className="cb-tx">{u.accept}</span>
          </button>
        </CallActions>
      </div>
    </div>
  );
}
