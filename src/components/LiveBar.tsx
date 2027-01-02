"use client";
/** #live-location: แถบ "กำลังแชร์ตำแหน่งให้…" ใต้หัวทุกหน้าระหว่างแชร์ · ปิดแถบไม่ได้ มีแค่หยุดแชร์ */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { UI } from "@/i18n/ui";
import { getShare, runLiveShare, stopShare, subscribeShare, type Share } from "@/lib/live-share";
import { leftText } from "@/lib/live-text";
import { followSlot } from "./CallSlot";
import { Icon } from "./Icon";

export function LiveBar({ l }: { l: UI["live"] }) {
  const s = useSyncExternalStore(subscribeShare, getShare, () => null);
  useEffect(() => runLiveShare(), []);
  return s && <Bar l={l} s={s} />;
}

function Bar({ l, s }: { l: UI["live"]; s: Share }) {
  const [el] = useState(() => {
    const d = document.createElement("div");
    d.className = "call-root";
    return d;
  });
  const [, tick] = useState(0);
  useLayoutEffect(() => followSlot(el, () => document.querySelector<HTMLElement>(".call-home")), [el]);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, []);
  return createPortal(
    <section className="live-bar" aria-label={l.card} data-testid="live-bar">
      <span className="live-dot" aria-hidden="true">
        <Icon name="map-pin" size={20} />
      </span>
      <span className="live-bar-tx">
        <b>{l.bar.replace("{name}", () => s.name)}</b>
        <span role="status">{s.stopping ? l.stopping : s.noGps ? l.noGps : leftText(l, s.end - performance.now())}</span>
      </span>
      <button type="button" className="live-stop" onClick={stopShare} disabled={s.stopping} data-testid="live-stop">
        {s.stopping ? l.stopping : l.stop}
      </button>
    </section>,
    el,
  );
}
