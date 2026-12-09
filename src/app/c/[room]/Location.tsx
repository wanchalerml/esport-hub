"use client";
/**
 * #chat-composer-plus: แชร์ตำแหน่งปัจจุบันครั้งเดียว (ไม่ติดตามสด)
 * ขอสิทธิ์ตอนกดเท่านั้น → แผ่นยืนยัน (แผนที่เล็ก + ความแม่น ±m) → ส่ง · พิกัด 5 ตำแหน่ง · เก็บในข้อความเท่านั้น
 * แผนที่เล็ก = ภาพ tile ฟรี OpenStreetMap ผ่าน /api/map/tile ของเรา (ไม่มี API เสียเงิน · เบราว์เซอร์ไม่ต่อ OSM ตรง)
 */
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import type { GeoPoint } from "@/realtime/protocol";

const TILE = 256;
const ZOOM = 16;

/** พิกัด → พิกเซลโลก (Web Mercator) ที่ซูม z */
function worldPx(lat: number, lng: number, z: number) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

export function round5(n: number) {
  return Math.round(n * 1e5) / 1e5;
}

/** ลิงก์เปิดแผนที่ (มือถือเปิดแอป Google Maps/แอปแผนที่ของเครื่องได้เอง) */
export function mapHref(p: GeoPoint) {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

export function MiniMap({ p, width, height }: { p: GeoPoint; width: number; height: number }) {
  const c = worldPx(p.lat, p.lng, ZOOM);
  const left = c.x - width / 2;
  const top = c.y - height / 2;
  const n = 2 ** ZOOM;
  const tiles: { x: number; y: number; dx: number; dy: number }[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++)
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++)
      if (ty >= 0 && ty < n) tiles.push({ x: ((tx % n) + n) % n, y: ty, dx: tx * TILE - left, dy: ty * TILE - top });
  // วงความแม่น (เมตรต่อพิกเซลที่ละติจูดนี้)
  const mpp = (156543.03392 * Math.cos((p.lat * Math.PI) / 180)) / n;
  const r = Math.min(Math.max(p.acc / mpp, 6), Math.max(width, height));
  return (
    // จอแคบ: กล่องหดตามที่ว่าง (≤ width) แต่ภาพตรึงกลางที่หมุดเสมอ
    <span className="minimap" style={{ width: `min(${width}px, 100%)`, height }} aria-hidden="true">
      <span className="minimap-layer" style={{ width, height }}>
        {tiles.map((t) => (
          <img key={`${t.x}-${t.y}`} src={`/chat/api/map/tile/${ZOOM}/${t.x}/${t.y}.png`} alt="" loading="lazy" draggable={false} style={{ left: t.dx, top: t.dy }} onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
        ))}
        <span className="minimap-acc" style={{ width: r * 2, height: r * 2 }} />
        <span className="minimap-pin">
          <Icon name="map-pin" size={30} />
        </span>
      </span>
      <span className="minimap-credit">© OpenStreetMap</span>
    </span>
  );
}

/** การ์ดตำแหน่งในแชท */
export function LocationCard({ u, p }: { u: UI; p: GeoPoint }) {
  return (
    <div className="loc-card" data-testid="loc-card" onClick={(e) => e.stopPropagation()}>
      <a href={mapHref(p)} target="_blank" rel="noreferrer" aria-label={u.openMap}>
        <MiniMap p={p} width={240} height={140} />
      </a>
      <span className="loc-meta">
        <Icon name="map-pin" size={16} /> {u.locationLabel} · {u.locationAccuracy.replace("{m}", String(p.acc))}
      </span>
      <a className="btn btn-sm loc-open" href={mapHref(p)} target="_blank" rel="noreferrer" data-testid="loc-open">
        <Icon name="map" size={18} /> {u.openMap}
      </a>
    </div>
  );
}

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
