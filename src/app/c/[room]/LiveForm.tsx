"use client";
/** #live-location · #live-arrive: ส่วน "แชร์สด" ในแผ่นตำแหน่ง — เลือกเวลาทุกครั้ง (ไม่จำ) · จุดหมายไม่บังคับ */
import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { startShare } from "@/lib/live-share";
import { distM } from "@/lib/live-track";
import { ARRIVE_M, LIVE_MINUTES, type GeoPoint } from "@/realtime/protocol";
import { pxWorld, Tiles, worldPx } from "./Location";

type LatLng = { lat: number; lng: number };
const W = 320;
const H = 220;

/** แตะ = วางหมุด · ลากหมุด = ขยับ · ลากแผนที่ = เลื่อน · ลูกศรบนแป้นพิมพ์ = ขยับหมุด */
function DestMap({ l, me, dest, near, onDest }: { l: UI["live"]; me: GeoPoint; dest: LatLng | null; near: boolean; onDest: (d: LatLng) => void }) {
  const [z, setZ] = useState(15);
  const [c, setC] = useState<LatLng>(me);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; pin: boolean; moved: boolean } | null>(null);
  const cw = worldPx(c.lat, c.lng, z);
  const at = (q: LatLng) => {
    const w = worldPx(q.lat, q.lng, z);
    return { left: w.x - cw.x + W / 2, top: w.y - cw.y + H / 2 };
  };
  const pick = (x: number, y: number) => {
    const r = box.current!.getBoundingClientRect();
    onDest(pxWorld(cw.x + x - r.left - r.width / 2, cw.y + y - r.top - r.height / 2, z));
  };
  const nudge = (dx: number, dy: number) => {
    const w = dest ? worldPx(dest.lat, dest.lng, z) : cw;
    const d = pxWorld(w.x + dx, w.y + dy, z);
    onDest(d);
    setC(d);
  };
  return (
    <div className="dest-map" ref={box} style={{ height: H }}>
      <div
        className="minimap"
        style={{ height: H, width: "100%" }}
        role="application"
        tabIndex={0}
        aria-label={l.destMap}
        data-testid="dest-map"
        onKeyDown={(e) => {
          const k = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16], Enter: [0, 0] }[e.key];
          if (!k) return;
          e.preventDefault();
          nudge(k[0], k[1]);
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, cx: cw.x, cy: cw.y, pin: !!(e.target as HTMLElement).closest("[data-dest]"), moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
          d.moved = true;
          if (d.pin) pick(e.clientX, e.clientY);
          else setC(pxWorld(d.cx - (e.clientX - d.x), d.cy - (e.clientY - d.y), z));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved && !d.pin) pick(e.clientX, e.clientY);
        }}
        onPointerCancel={() => (drag.current = null)}
      >
        <span className="minimap-layer" style={{ width: W, height: H }}>
          <Tiles cx={cw.x} cy={cw.y} z={z} width={W} height={H} />
          <span className="live-me" style={at(me)} />
          {dest && (
            <span className="minimap-pin dest-pin" data-dest style={at(dest)} data-testid="dest-pin">
              <Icon name="map-pin" size={36} />
            </span>
          )}
        </span>
        <span className="minimap-credit">© OpenStreetMap</span>
      </div>
      {/* ทับบนแผนที่: ความสูงแผ่นไม่เปลี่ยนระหว่างลากหมุด (แผ่นชิดล่าง แผนที่จะเลื่อนหนีนิ้ว) */}
      <span role="status">
        {near && (
          <span className="dest-near" data-testid="dest-near">
            {l.destNear}
          </span>
        )}
      </span>
      <span className="dest-zoom">
        <button type="button" onClick={() => setZ((v) => Math.min(18, v + 1))} aria-label={l.zoomIn}>
          <Icon name="plus" size={22} />
        </button>
        <button type="button" onClick={() => setZ((v) => Math.max(5, v - 1))} aria-label={l.zoomOut}>
          <Icon name="minus" size={22} />
        </button>
      </span>
    </div>
  );
}

export function LiveForm({ u, room, name, p, onClose }: { u: UI; room: string; name: string; p: GeoPoint; onClose: () => void }) {
  const l = u.live;
  const [minutes, setMinutes] = useState<number | null>(null);
  const [dest, setDest] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const say = (s: string) => s.replace("{name}", () => name);
  const near = !!dest && distM(p, dest) <= ARRIVE_M;
  async function start() {
    if (!minutes || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await startShare(room, { minutes, p, dest, showDest: show });
      onClose();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setErr(code === "age_required" ? null : code === "live_busy" ? l.errBusy : /^(live_unavailable|room_forbidden)$/.test(code) ? l.errUnavailable : l.errStart);
      setBusy(false);
    }
  }
  return (
    <div className="stack live-form" data-testid="live-form">
      <p className="live-note">
        <Icon name="map-pin" size={20} /> {l.openOnly}
      </p>
      <fieldset className="live-times">
        <legend>{l.howLong}</legend>
        {LIVE_MINUTES.map((m, i) => (
          <label key={m} className="live-opt">
            <input type="radio" name="live-min" checked={minutes === m} onChange={() => setMinutes(m)} />
            <span>{[l.m15, l.h1, l.h8][i]}</span>
          </label>
        ))}
      </fieldset>
      {!picking ? (
        <button type="button" className="btn" onClick={() => setPicking(true)} data-testid="dest-add">
          <Icon name="map-pin" size={20} /> {l.destAdd}
        </button>
      ) : (
        <div className="stack dest-box">
          <p className="help">{say(l.destHelp)}</p>
          <DestMap l={l} me={p} dest={dest} near={near} onDest={setDest} />
          <label className="live-check">
            <input type="checkbox" checked={show} disabled={!dest} onChange={(e) => setShow(e.target.checked)} data-testid="dest-show" />
            <span>{say(l.destShow)}</span>
          </label>
          <button type="button" className="btn" onClick={() => (setDest(null), setShow(false), setPicking(false))}>
            {l.destClear}
          </button>
        </div>
      )}
      <p className="help">{say(l.sees)}</p>
      {err && (
        <p className="error" role="alert" data-testid="live-err">
          {err}
        </p>
      )}
      <div className="sheet-actions">
        <button type="button" className="btn" onClick={onClose}>
          {u.cancel}
        </button>
        <button type="button" className="btn btn-primary" disabled={!minutes || busy} onClick={start} data-testid="live-start">
          <Icon name="map-pin" size={20} /> {busy ? l.starting : l.start}
        </button>
      </div>
    </div>
  );
}
