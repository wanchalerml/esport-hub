"use client";
/** #live-location: การ์ดแชร์สดในแชท (โหลดเมื่อมีการ์ดในห้อง) · จุดมาจาก lib/live-points เท่านั้น จบแล้ว = ไม่มีพิกัด */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { pointOf, subscribePoints } from "@/lib/live-points";
import { leftText } from "@/lib/live-text";
import { relTime } from "@/lib/rel-time";
import { LIVE_STALE_MS, type GeoPoint, type LiveArrived, type LiveCard as Live } from "@/realtime/protocol";
import { accPx, mapHref, Tiles, worldPx } from "./Location";

const W = 240;
const H = 160;
const EDGE = 34;
type LatLng = { lat: number; lng: number };

/** ซูมมากสุดที่เห็นทั้งหมุดและจุดหมาย */
function fit(p: LatLng, dest?: LatLng) {
  for (let z = 16; z > 3; z--) {
    const a = worldPx(p.lat, p.lng, z);
    const b = dest ? worldPx(dest.lat, dest.lng, z) : a;
    if (Math.abs(a.x - b.x) <= W - EDGE * 2.5 && Math.abs(a.y - b.y) <= H - EDGE * 2.5) return { z, lat: (p.lat + (dest?.lat ?? p.lat)) / 2, lng: (p.lng + (dest?.lng ?? p.lng)) / 2 };
  }
  return { z: 3, lat: p.lat, lng: p.lng };
}

/** ขยับหมุดในภาพเดิมก่อน · เลื่อนภาพ (โหลด tile ใหม่) เมื่อหมุดใกล้ขอบ หรือใกล้จุดหมายพอจะซูมเข้าได้ 2 ขั้น */
function LiveMap({ p, dest, stale, name, avatar }: { p: GeoPoint; dest?: LatLng; stale: boolean; name: string; avatar: string | null }) {
  const view = useRef(fit(p, dest));
  const at = (q: LatLng) => {
    const v = view.current;
    const c = worldPx(v.lat, v.lng, v.z);
    const w = worldPx(q.lat, q.lng, v.z);
    return { x: w.x - c.x + W / 2, y: w.y - c.y + H / 2 };
  };
  let pin = at(p);
  if (pin.x < EDGE || pin.x > W - EDGE || pin.y < EDGE + 14 || pin.y > H - 16 || (dest && fit(p, dest).z >= view.current.z + 2)) {
    view.current = fit(p, dest);
    pin = at(p);
  }
  const v = view.current;
  const c = worldPx(v.lat, v.lng, v.z);
  const d = dest && at(dest);
  const r = accPx(p, v.z, W);
  return (
    <span className="minimap" style={{ width: `min(${W}px, 100%)`, height: H }} aria-hidden="true">
      <span className="minimap-layer" style={{ width: W, height: H }}>
        <Tiles cx={c.x} cy={c.y} z={v.z} width={W} height={H} />
        {d && (
          <span className="minimap-pin" style={{ left: d.x, top: d.y }} data-testid="live-dest">
            <Icon name="map-pin" size={30} />
          </span>
        )}
        <span className="minimap-acc" style={{ left: pin.x, top: pin.y, width: r * 2, height: r * 2 }} />
        <span className={stale ? "live-pin stale" : "live-pin"} style={{ left: pin.x, top: pin.y }} data-testid="live-pin">
          <Avatar name={name} src={avatar} size={32} />
        </span>
      </span>
      <span className="minimap-credit">© OpenStreetMap</span>
    </span>
  );
}

export function LiveMessage({ u, id, live, mine, name, avatar, locale }: { u: UI; id: string; live: Live | LiveArrived; mine: boolean; name: string; avatar: string | null; locale: string }) {
  const l = u.live;
  if ("arrive" in live)
    return (
      <span className="live-arrived" data-testid="live-arrived">
        <Icon name="check" size={20} /> {mine ? l.arrivedMe : l.arrived.replace("{name}", () => name)}
      </span>
    );
  return <Card u={u} id={id} live={live} name={name} avatar={avatar} locale={locale} />;
}

function Card({ u, id, live, name, avatar, locale }: { u: UI; id: string; live: Live; name: string; avatar: string | null; locale: string }) {
  const l = u.live;
  const pt = useSyncExternalStore(subscribePoints, () => pointOf(id), () => null);
  const [, tick] = useState(0);
  const now = performance.now();
  const left = pt ? pt.left - (now - pt.got) : live.until - Date.now();
  const on = !live.end && left > 0;
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, [on]);
  if (!on)
    return (
      <span className="live-ended" data-testid="live-ended">
        <Icon name="map-pin" size={20} /> {l.ended}
      </span>
    );
  const age = pt ? pt.age + (now - pt.got) : 0;
  const stale = age > LIVE_STALE_MS;
  return (
    <div className="loc-card live-card" data-testid="live-card" data-stale={stale || undefined} onClick={(e) => e.stopPropagation()}>
      {pt && (
        <a href={mapHref(pt.p)} target="_blank" rel="noreferrer" aria-label={u.openMap}>
          <LiveMap p={pt.p} dest={pt.dest} stale={stale} name={name} avatar={avatar} />
        </a>
      )}
      <b className="loc-meta">
        <Icon name="map-pin" size={16} /> {l.card}
      </b>
      <span className="live-when" data-testid="live-when">
        {pt ? (stale ? l.stale : l.updated).replace("{t}", age < 60_000 ? l.justNow : relTime(-age, 0, locale)) : l.waiting}
      </span>
      <span className="live-when">{leftText(l, left)}</span>
      {pt && (
        <a className="btn btn-sm loc-open" href={mapHref(pt.p)} target="_blank" rel="noreferrer">
          <Icon name="map" size={18} /> {u.openMap}
        </a>
      )}
    </div>
  );
}
