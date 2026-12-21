"use client";
/** #tuneup-chat-bundle: แผ่นแชร์ตำแหน่งแยกไฟล์ → โหลดตอนกดแชร์ตำแหน่งครั้งแรก (next/dynamic) ไม่อยู่ใน JS แรกของห้องแชท */
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import type { GeoPoint } from "@/realtime/protocol";
import { MiniMap, round5 } from "./Location";

type State = { s: "finding" } | { s: "ok"; p: GeoPoint } | { s: "denied" } | { s: "unavailable" };

/** แผ่นยืนยันก่อนส่ง · ขอสิทธิ์ตอนเปิดแผ่น (= ตอนผู้ใช้กดปุ่ม) */
export function LocationSheet({ u, onSend, onClose }: { u: UI; onSend: (p: GeoPoint) => void; onClose: () => void }) {
  const [st, setSt] = useState<State>({ s: "finding" });
  const find = useCallback(() => {
    setSt({ s: "finding" });
    if (!("geolocation" in navigator) || !window.isSecureContext) return setSt({ s: "unavailable" });
    navigator.geolocation.getCurrentPosition(
      (pos) => setSt({ s: "ok", p: { lat: round5(pos.coords.latitude), lng: round5(pos.coords.longitude), acc: Math.max(1, Math.round(pos.coords.accuracy || 0)) } }),
      (err) => setSt({ s: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable" }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }, []);
  useEffect(() => {
    find();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [find, onClose]);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.locationTitle} onClick={onClose} data-testid="loc-sheet">
      <div className="card stack sheet-panel loc-sheet" onClick={(e) => e.stopPropagation()}>
        <strong>{u.locationTitle}</strong>
        {st.s === "finding" && <p className="help" role="status">{u.locationFinding}</p>}
        {st.s === "ok" && (
          <>
            <MiniMap p={st.p} width={280} height={160} />
            <p className="help" style={{ margin: 0 }} data-testid="loc-acc">
              {u.locationAccuracy.replace("{m}", String(st.p.acc))} · {u.locationOnce}
            </p>
          </>
        )}
        {(st.s === "denied" || st.s === "unavailable") && (
          <p className="error" role="alert" data-testid="loc-error">
            {st.s === "denied" ? u.locationDenied : u.locationUnavailable}
          </p>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>
            {u.cancel}
          </button>
          {st.s === "ok" ? (
            <button type="button" className="btn btn-primary" data-testid="loc-send" onClick={() => onSend(st.p)}>
              <Icon name="send" size={20} /> {u.sendLocation}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" data-testid="loc-retry" disabled={st.s === "finding"} onClick={find}>
              {u.locationRetry}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
