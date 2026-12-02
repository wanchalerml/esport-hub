"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { BADGE_KEY, badgeEnabled } from "@/components/BadgeSync";
import { saverPref, setSaverPref, type SaverPref } from "@/lib/call-quality";
import { ringPrefs, setDnd, setRingSound, startRinging, stopRinging, unlockAudio } from "@/lib/ring";

/** เสียงเรียกเข้า (#esport-ring-groupcall) — ตั้งค่าต่อเครื่อง · ลองฟังได้ */
export function RingSettings({ u }: { u: UI }) {
  const [p, setP] = useState({ sound: true, dnd: false });
  const [testing, setTesting] = useState(false);
  const [badgeOn, setBadgeOn] = useState(true);
  useEffect(() => setBadgeOn(badgeEnabled()), []);
  const [saver, setSaver] = useState<SaverPref>("auto");
  useEffect(() => setSaver(saverPref()), []);
  useEffect(() => {
    setP(ringPrefs());
    unlockAudio();
    return () => stopRinging();
  }, []);
  return (
    <section className="card stack" data-guide="ring">
      <strong>{u.ringTitle}</strong>
      <label className="check">
        <input type="checkbox" checked={p.sound} onChange={(e) => (setRingSound(e.target.checked), setP(ringPrefs()))} /> {u.ringSound}
      </label>
      <label className="check">
        <input type="checkbox" checked={p.dnd} onChange={(e) => (setDnd(e.target.checked), setP(ringPrefs()))} /> {u.ringDnd}
      </label>
      <button
        type="button"
        className="btn-sm"
        aria-pressed={testing}
        onClick={() => {
          if (testing) {
            stopRinging();
            setTesting(false);
          } else {
            setTesting(startRinging());
            setTimeout(() => (stopRinging(), setTesting(false)), 4500);
          }
        }}
      >
        {testing ? u.ringTestStop : u.ringTest}
      </button>
      <p className="help" style={{ margin: 0 }}>{u.ringClosedAppNote}</p>
      <label className="check" data-guide="badge">
        <input
          type="checkbox"
          checked={badgeOn}
          onChange={(e) => {
            try {
              localStorage.setItem(BADGE_KEY, e.target.checked ? "1" : "0");
            } catch {
              // ไม่มี storage
            }
            setBadgeOn(e.target.checked);
            window.dispatchEvent(new Event("badge-pref"));
          }}
        />{" "}
        {u.badgeSetting}
      </label>
      <p className="help" style={{ margin: 0 }}>{u.badgeHelp}</p>
      <label data-guide="data-saver">
        {u.dataSaverSetting}
        <select className="search" value={saver} onChange={(e) => (setSaverPref(e.target.value as SaverPref), setSaver(e.target.value as SaverPref))}>
          {(["auto", "on", "off"] as const).map((k) => (
            <option key={k} value={k}>{u.dataSaverOpts[k]}</option>
          ))}
        </select>
      </label>
      <p className="help" style={{ margin: 0 }}>{u.dataSaverHelp}</p>
    </section>
  );
}
