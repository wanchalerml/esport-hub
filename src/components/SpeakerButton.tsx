"use client";
/**
 * ปุ่ม "ลำโพง" ของจอสายทุกแบบ (#esport-call-speaker)
 * - เครื่องที่มีคู่ ลำโพง/ลำโพงหู (setSinkId) → แตะ = สลับทันที · ปุ่มข้าง ๆ เปิดเมนูอุปกรณ์ (บลูทูธ/หูฟังสาย) ถ้ามีมากกว่าคู่นั้น
 * - เครื่องที่ไม่มีคู่ (คอม/Android ส่วนใหญ่) → แตะ = เมนูเลือกอุปกรณ์เสียง + คำแนะนำ
 * - เบราว์เซอร์ที่สลับจากเว็บไม่ได้ (iPhone Safari ฯลฯ) → ปุ่มไม่ซ่อน: แตะ = คำแนะนำ (ศูนย์ควบคุม/AirPlay/เสียบหูฟัง)
 * ring = หน้าจอสายเข้าก่อนรับ: แค่จำค่าที่เลือกให้สายที่กำลังจะรับ
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import {
  isIos,
  listOutputs,
  outputState,
  outputSupport,
  pickOutput,
  rememberNext,
  setOutput,
  speakerPair,
  subscribeOutput,
  type OutDevice,
  type OutSupport,
} from "@/lib/audio-output";

type Variant = "call" | "icon";

export function SpeakerButton({ u, variant = "call", ring, defaultSpeaker = false, extraHint }: { u: UI; variant?: Variant; ring?: boolean; defaultSpeaker?: boolean; extraHint?: string }) {
  const st = useSyncExternalStore(subscribeOutput, outputState, outputState);
  const [support, setSupport] = useState<OutSupport>("none");
  const [devs, setDevs] = useState<OutDevice[]>([]);
  const [menu, setMenu] = useState(false);
  const [ringSpeaker, setRingSpeaker] = useState(defaultSpeaker);

  useEffect(() => {
    setSupport(outputSupport());
    let live = true;
    const load = () => void listOutputs().then((d) => live && setDevs(d));
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      live = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, []);
  useEffect(() => {
    if (menu) void listOutputs().then(setDevs); // ชื่ออุปกรณ์อ่านได้หลังอนุญาตไมค์ → โหลดใหม่ตอนเปิดเมนู
  }, [menu]);

  const pair = support === "sink" ? speakerPair(devs) : null;
  const canPick = typeof navigator !== "undefined" && typeof (navigator.mediaDevices as { selectAudioOutput?: unknown } | undefined)?.selectAudioOutput === "function";
  const toggles = ring ? support === "sink" : !!pair;
  const speaker = ring ? ringSpeaker : st.speaker;
  const current = devs.find((d) => d.id === st.deviceId);
  const name = (d: OutDevice, i: number) => (d.kind === "other" ? u.audioOutKinds.other.replace("{n}", String(i + 1)) : u.audioOutKinds[d.kind]);

  const status = toggles ? (speaker ? u.audioOutKinds.speaker : u.audioOutKinds.earpiece) : current && current.kind !== "default" ? name(current, devs.indexOf(current)) : u.audioOutAuto;
  const label = toggles ? (speaker ? u.speakerOff : u.speakerOn) : `${u.speaker} · ${u.audioOut}`;

  function tap() {
    if (!toggles) return setMenu(true);
    const next = !speaker;
    if (ring) {
      setRingSpeaker(next);
      return rememberNext(next);
    }
    setOutput({ speaker: next, deviceId: next ? pair!.speaker : pair!.earpiece });
  }
  // มีอุปกรณ์อื่นนอกจากคู่ลำโพง/ลำโพงหู (บลูทูธ/หูฟัง) → ปุ่มเมนูแยก
  const more = !ring && !!pair && (devs.some((d) => d.kind === "bluetooth" || d.kind === "wired") || canPick);

  const hint =
    support === "none" ? (isIos() ? u.audioOutHint.ios : u.audioOutHint.none) : support === "sink" && devs.filter((d) => d.kind !== "default").length <= 1 && !canPick ? u.audioOutHint.one : null;

  const btn =
    variant === "call" ? (
      <button type="button" className={speaker && toggles ? "call-btn on" : "call-btn"} aria-pressed={toggles ? speaker : undefined} aria-haspopup={toggles ? undefined : "dialog"} aria-label={label} title={label} data-testid="call-speaker" data-support={support} data-toggle={toggles ? "1" : "0"} onClick={tap}>
        <Icon name={toggles && !speaker ? "ear" : "volume-2"} />
        <span>{u.speaker}</span>
        <small className="call-btn-sub" data-testid="speaker-status">{status}</small>
      </button>
    ) : (
      <button type="button" className={speaker && toggles ? "ibtn ibtn-accent" : "ibtn ibtn-glass"} aria-pressed={toggles ? speaker : undefined} aria-haspopup={toggles ? undefined : "dialog"} aria-label={`${label} (${status})`} title={`${label} (${status})`} data-testid="call-speaker" data-support={support} data-toggle={toggles ? "1" : "0"} onClick={tap}>
        <Icon name={toggles && !speaker ? "ear" : "volume-2"} />
      </button>
    );

  return (
    <>
      {btn}
      {more && (
        <button type="button" className={variant === "call" ? "call-btn call-btn-more" : "ibtn ibtn-glass"} aria-label={u.audioOut} title={u.audioOut} aria-haspopup="dialog" data-testid="speaker-menu-btn" onClick={() => setMenu(true)}>
          <Icon name="headphones" />
        </button>
      )}
      {menu && (
        <div className="audio-menu-back" onClick={() => setMenu(false)}>
          <div className="audio-menu" role="dialog" aria-modal="true" aria-label={u.audioOut} data-testid="audio-menu" onClick={(e) => e.stopPropagation()}>
            <strong>{u.audioOut}</strong>
            {support === "sink" && devs.length > 0 && !ring && (
              <ul role="radiogroup" aria-label={u.audioOut}>
                {devs.map((d, i) => {
                  const on = st.deviceId === d.id || (!st.deviceId && d.kind === "default");
                  return (
                    <li key={d.id || i}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={on ? "audio-dev on" : "audio-dev"}
                        data-kind={d.kind}
                        onClick={() => {
                          setOutput({ deviceId: d.id === "default" ? "" : d.id, speaker: d.kind === "speaker" });
                          setMenu(false);
                        }}
                      >
                        <Icon name={d.kind === "bluetooth" ? "bluetooth" : d.kind === "wired" ? "headphones" : d.kind === "earpiece" ? "ear" : "volume-2"} />
                        <span>
                          {name(d, i)}
                          {d.label && d.kind !== "default" && <small>{d.label}</small>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {canPick && !ring && (
              <button type="button" className="btn" data-testid="audio-pick" onClick={() => void pickOutput().then((d) => d && setMenu(false))}>
                {u.audioOutPick}
              </button>
            )}
            {hint && <p className="help" data-testid="audio-hint">{hint}</p>}
            {extraHint && <p className="help" data-testid="audio-hint-extra">{extraHint}</p>}
            <button type="button" className="btn" onClick={() => setMenu(false)}>{u.audioOutClose}</button>
          </div>
        </div>
      )}
    </>
  );
}
