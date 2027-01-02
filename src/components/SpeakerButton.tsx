"use client";
/**
 * ปุ่ม "ลำโพง" ของจอสายทุกแบบ (#esport-call-speaker · #call-audio-output)
 * - มีลำโพง + ทางส่วนตัว (หูฟังโทรศัพท์/บลูทูธ/หูฟังมีสาย) → แตะ = สลับทันที · กดค้าง/ลูกศร = รายการอุปกรณ์ (เมื่อมี > 2 ตัว)
 * - ไม่มีคู่แต่มีหลายอุปกรณ์ (คอม: ลำโพง/หูฟัง USB) → แตะ = รายการ
 * - Firefox (selectAudioOutput) → แตะ = ตัวเลือกของเบราว์เซอร์
 * - สลับไม่ได้จริง → ซ่อนปุ่ม (ไม่มีแผ่นทางตัน)
 * ring = หน้าจอสายเข้าก่อนรับ: แค่จำค่าที่เลือกให้สายที่กำลังจะรับ (แสดงเฉพาะเครื่องที่น่าจะสลับได้)
 */
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import {
  chooseOutput,
  isAndroid,
  isIos,
  listChoices,
  onDevicesChanged,
  outputState,
  outputSupport,
  pickOutput,
  peekNext,
  rememberNext,
  ringHeadset,
  speakerPair,
  subscribeOutput,
  type OutDevice,
  type OutKind,
  type OutSupport,
} from "@/lib/audio-output";

type Variant = "call" | "icon";
const HOLD_MS = 500;

export function SpeakerButton({ u, variant = "call", ring, extraHint }: { u: UI; variant?: Variant; /** จอสายเข้า = callId ของสายนั้น */ ring?: string; extraHint?: string }) {
  const st = useSyncExternalStore(subscribeOutput, outputState, outputState);
  const [choices, setChoices] = useState<{ via: OutSupport; devs: OutDevice[] }>({ via: "none", devs: [] });
  const [menu, setMenu] = useState(false);
  const [ringSpeaker, setRingSpeaker] = useState(true);
  const [ringExt, setRingExt] = useState<OutKind | null>(null);
  const [ringOk, setRingOk] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const last = useRef<OutDevice[]>([]);

  useEffect(() => {
    if (ring) {
      const s = outputSupport();
      setRingOk(s !== "none" && s !== "pick" && !isIos()); // iPhone สลับได้หลังเปิดไมค์เท่านั้น → ปุ่มอยู่ในจอสาย
      const was = peekNext(ring);
      setRingSpeaker(was ?? true);
      let on = true;
      void ringHeadset().then((k) => {
        if (!on || !k) return;
        setRingExt(k);
        if (peekNext(ring) === null) setRingSpeaker(false); // ต่อหูฟังอยู่ = สายจะเริ่มที่หูฟัง
      });
      return () => {
        on = false;
      };
    }
    let live = true;
    const load = (changed: boolean) =>
      void listChoices().then((c) => {
        if (!live) return;
        if (changed) void onDevicesChanged(last.current, c);
        last.current = c.devs;
        setChoices(c);
      });
    load(false);
    const onChange = () => load(true);
    navigator.mediaDevices?.addEventListener?.("devicechange", onChange);
    return () => {
      live = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", onChange);
    };
  }, [ring]);
  // ไมค์ของสายผูก/เปลี่ยน (registerMic) หรือทางสลับเปลี่ยน → โหลดรายการใหม่
  useEffect(() => {
    if (ring) return;
    let live = true;
    void listChoices().then((c) => {
      if (!live) return;
      last.current = c.devs;
      setChoices(c);
    });
    return () => {
      live = false;
    };
  }, [ring, st.via, st.deviceId]);

  const { via, devs } = choices;
  const pair = speakerPair(devs);
  const many = devs.filter((d) => d.kind !== "default").length > 2 || (!pair && devs.length >= 2);
  const toggles = ring ? ringOk : !!pair;
  const speaker = ring ? ringSpeaker : st.speaker;
  const current = devs.find((d) => d.id === st.deviceId) ?? (st.via === "sink" && !st.deviceId ? devs.find((d) => d.kind === "default") : undefined) ?? devs.find((d) => d.kind === st.kind);
  const name = (d: OutDevice, i: number) => (d.kind === "other" ? u.audioOutKinds.other.replace("{n}", String(i + 1)) : u.audioOutKinds[d.kind]);

  // สลับไม่ได้จริง = ไม่มีปุ่ม
  if (ring ? !ringOk : via === "none" || (via !== "pick" && !pair && !many)) return null;

  const status = ring
    ? speaker
      ? u.audioOutKinds.speaker
      : u.audioOutKinds[ringExt ?? "earpiece"]
    : current
      ? name(current, devs.indexOf(current))
      : u.audioOutAuto;
  const label = toggles ? (speaker ? u.speakerOff : u.speakerOn) : `${u.speaker} · ${u.audioOut}`;

  function tap() {
    if (held.current) {
      held.current = false;
      return;
    }
    if (ring) {
      const next = !speaker;
      setRingSpeaker(next);
      return rememberNext(next, ring);
    }
    if (via === "pick" && !pair) return void pickOutput();
    if (!pair) return setMenu(true);
    void chooseOutput(speaker ? pair.other : pair.speaker, via);
  }
  const up = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  const common = {
    type: "button" as const,
    "aria-pressed": toggles ? speaker : undefined,
    "aria-haspopup": toggles ? undefined : ("dialog" as const),
    "data-testid": "call-speaker",
    "data-support": ring ? outputSupport() : via,
    "data-toggle": toggles ? "1" : "0",
    onClick: tap,
    onPointerDown: () => {
      if (ring || !many) return;
      held.current = false;
      hold.current = setTimeout(() => {
        held.current = true;
        setMenu(true);
      }, HOLD_MS);
    },
    onPointerUp: up,
    onPointerLeave: up,
    onPointerCancel: up,
    onContextMenu: (e: MouseEvent) => {
      if (!many || ring) return;
      e.preventDefault();
      up();
      setMenu(true);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (many && !ring && (e.key === "ArrowUp" || (e.altKey && e.key === "ArrowDown"))) {
        e.preventDefault();
        setMenu(true);
      }
    },
  };
  // จอสาย: ปุ่มชื่อ "ลำโพง" ต้องเป็นรูปลำโพง (เดิมเป็นรูปหู หาไม่เจอ · #call-no-sound) — ทางที่ใช้อยู่บอกที่ OutputLine
  const privIcon = current?.kind === "bluetooth" ? "bluetooth" : current?.kind === "wired" ? "headphones" : variant === "call" ? "volume-2" : "ear";
  const icon = <Icon name={toggles && !speaker ? privIcon : "volume-2"} />;
  const more = many && !ring && toggles && (
    <button type="button" className="spk-more" aria-haspopup="dialog" aria-label={u.audioOut} title={u.audioOut} data-testid="audio-more" onClick={() => setMenu(true)}>
      <Icon name="chevron-up" size={14} />
    </button>
  );

  const btn =
    variant === "call" ? (
      <button {...common} className={speaker && toggles ? "call-btn on" : "call-btn"} aria-label={label} title={label}>
        <span className="cb-ic">{icon}</span>
        <span className="cb-tx">{u.speaker}</span>
        <small className="call-btn-sub sr-only" data-testid="speaker-status">{status}</small>
      </button>
    ) : (
      <button {...common} className={speaker && toggles ? "ibtn ibtn-accent" : "ibtn ibtn-glass"} aria-label={`${label} (${status})`} title={`${label} (${status})`}>
        {icon}
      </button>
    );

  return (
    <>
      {more ? (
        <span className={variant === "call" ? "spk-wrap" : "spk-wrap spk-wrap-icon"}>
          {btn}
          {more}
        </span>
      ) : (
        btn
      )}
      {menu && (
        <div className="audio-menu-back" onClick={() => setMenu(false)} onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
          <div className="audio-menu sheet-panel" role="dialog" aria-modal="true" aria-label={u.audioOut} data-testid="audio-menu" onClick={(e) => e.stopPropagation()}>
            <strong>{u.audioOut}</strong>
            {devs.length > 0 && (
              <ul role="radiogroup" aria-label={u.audioOut}>
                {devs.map((d, i) => {
                  const on = current?.id === d.id;
                  return (
                    <li key={d.id || i}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={on ? "audio-dev on" : "audio-dev"}
                        data-kind={d.kind}
                        onClick={() => {
                          void chooseOutput(d, via);
                          setMenu(false);
                        }}
                      >
                        <Icon name={d.kind === "bluetooth" ? "bluetooth" : d.kind === "wired" ? "headphones" : d.kind === "earpiece" ? "ear" : "volume-2"} />
                        <span>
                          {name(d, i)}
                          {d.label && d.kind !== "default" && via === "sink" && <small>{d.label}</small>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {via === "pick" && (
              <button type="button" className="btn" data-testid="audio-pick" onClick={() => void pickOutput().then((d) => d && setMenu(false))}>
                {u.audioOutPick}
              </button>
            )}
            {extraHint && <p className="help" data-testid="audio-hint-extra">{extraHint}</p>}
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setMenu(false)}>{u.audioOutClose}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** #call-no-sound: บรรทัดบอกว่าเสียงสายออกทางไหน · คอมที่ไม่รู้ชนิด = ไม่ขึ้น */
export function OutputLine({ u }: { u: UI }) {
  const st = useSyncExternalStore(subscribeOutput, outputState, outputState);
  const k = st.kind && st.kind !== "default" && st.kind !== "other" ? st.kind : null;
  if (!k && !isAndroid() && !isIos()) return null;
  const icon = k === "earpiece" ? "ear" : k === "bluetooth" ? "bluetooth" : k === "wired" ? "headphones" : "volume-2";
  return (
    <span className="call-out" role="status" data-testid="call-out" data-kind={k ?? "auto"}>
      <Icon name={icon} size={18} />
      <span>{k === "earpiece" ? u.callOut.ear : k ? u.callOut.on.replace("{name}", u.audioOutKinds[k]) : u.callOut.auto}</span>
    </span>
  );
}
