"use client";
/**
 * #chat-composer-plus: แชร์ตำแหน่งปัจจุบันครั้งเดียว (ไม่ติดตามสด)
 * ขอสิทธิ์ตอนกดเท่านั้น → แผ่นยืนยัน (แผนที่เล็ก + ความแม่น ±m) → ส่ง · พิกัด 5 ตำแหน่ง · เก็บในข้อความเท่านั้น
 * แผนที่เล็ก = ภาพ tile ฟรี OpenStreetMap ผ่าน /api/map/tile ของเรา (ไม่มี API เสียเงิน · เบราว์เซอร์ไม่ต่อ OSM ตรง)
 */

import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import type { GeoPoint } from "@/realtime/protocol";

const TILE = 256;
const ZOOM = 16;

/** พิกัด → พิกเซลโลก (Web Mercator) ที่ซูม z */
export function worldPx(lat: number, lng: number, z: number) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

/** พิกเซลโลก → พิกัด */
export function pxWorld(x: number, y: number, z: number) {
  const n = TILE * 2 ** z;
  return { lat: round5((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI), lng: round5(((((x / n) * 360) % 360) + 360) % 360 - 180) };
}

export function round5(n: number) {
  return Math.round(n * 1e5) / 1e5;
}

/** ลิงก์เปิดแผนที่ (มือถือเปิดแอป Google Maps/แอปแผนที่ของเครื่องได้เอง) */
export function mapHref(p: GeoPoint) {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

/** ภาพแผนที่รอบจุดกลาง (พิกเซลโลกที่ซูม z) */
export function Tiles({ cx, cy, z, width, height }: { cx: number; cy: number; z: number; width: number; height: number }) {
  const left = cx - width / 2;
  const top = cy - height / 2;
  const n = 2 ** z;
  const tiles: { x: number; y: number; dx: number; dy: number }[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++)
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++)
      if (ty >= 0 && ty < n) tiles.push({ x: ((tx % n) + n) % n, y: ty, dx: tx * TILE - left, dy: ty * TILE - top });
  return tiles.map((t) => (
    <img key={`${z}-${t.x}-${t.y}-${Math.floor((t.dx + left) / TILE / n)}`} src={`/chat/api/map/tile/${z}/${t.x}/${t.y}.png`} alt="" draggable={false} style={{ left: t.dx, top: t.dy }} onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
  ));
}

/** รัศมีวงความแม่นเป็นพิกเซล (เมตรต่อพิกเซลที่ละติจูดนี้) */
export function accPx(p: GeoPoint, z: number, max: number) {
  const mpp = (156543.03392 * Math.cos((p.lat * Math.PI) / 180)) / 2 ** z;
  return Math.min(Math.max(p.acc / mpp, 6), max);
}

export function MiniMap({ p, width, height }: { p: GeoPoint; width: number; height: number }) {
  const c = worldPx(p.lat, p.lng, ZOOM);
  const r = accPx(p, ZOOM, Math.max(width, height));
  return (
    // จอแคบ: กล่องหดตามที่ว่าง (≤ width) แต่ภาพตรึงกลางที่หมุดเสมอ
    <span className="minimap" style={{ width: `min(${width}px, 100%)`, height }} aria-hidden="true">
      <span className="minimap-layer" style={{ width, height }}>
        <Tiles cx={c.x} cy={c.y} z={ZOOM} width={width} height={height} />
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
