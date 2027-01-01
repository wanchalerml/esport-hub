"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { IxzySmall } from "@/components/IxzyFace";
import { readVoiceStyle, saveVoiceStyle, speakDevice } from "@/lib/ixzy-speak";
import type { VoiceStyle } from "@/lib/ixzy-voice";
import { clipUrl } from "@/lib/voice-clips";
import { callBusy } from "@/lib/call-line";

type Data = { name: string; defaultName: string; custom: boolean; speak?: "short" | "full"; input?: "auto" | "ptt"; caption?: boolean; memory: { on: boolean; consented: boolean; minor: boolean; allowed: boolean; notes: { id: string; note: string; created_at: number }[] } };

/** ตั้งค่าผู้ช่วย AI (#esport-ai-assistant): ชื่อ · สวิตช์ความจำ (ยินยอมก่อน · ผู้เยาว์ต้องผู้ปกครองยินยอม) · ดู/ลบสิ่งที่จำ */
export function AssistantSettings({ u, locale, initial }: { u: UI; locale: string; initial: Data }) {
  const a = u.asst;
  const [d, setD] = useState(initial);
  const [name, setName] = useState(initial.custom ? initial.name : "");
  const [err, setErr] = useState<string | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const reload = async () => setD(await api<Data>("/chat/api/assistant"));
  const run = async (f: () => Promise<unknown>) => {
    setErr(null);
    try {
      await f();
      await reload();
    } catch (e) {
      const c = e instanceof Error ? e.message : "";
      if (c === "memory_consent_required") setAskConsent(true);
      else setErr(a.errors[c as keyof typeof a.errors] ?? u.error);
    }
  };
  return (
    <div className="stack" data-testid="assistant-settings">
      <section className="card stack">
        <div className="row" style={{ gap: 10, alignItems: "center" }}>
          <IxzySmall mode="happy" />
          <strong data-testid="assistant-name">{d.name}</strong>
        </div>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api("/chat/api/assistant/name", { method: "PUT", body: JSON.stringify({ name }) }));
          }}
        >
          <label>
            {a.nameLabel}
            <input value={name} maxLength={20} placeholder={d.defaultName} onChange={(e) => setName(e.target.value)} />
          </label>
          <p className="help" style={{ margin: 0 }}>{a.nameHelp}</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-hero">{a.save}</button>
            {d.custom && (
              <button type="button" className="btn-sm" onClick={() => (setName(""), void run(() => api("/chat/api/assistant/name", { method: "PUT", body: JSON.stringify({ name: null }) })))}>
                {a.reset}
              </button>
            )}
          </div>
        </form>
      </section>
      {/* #kool-voice-short H: โหมดเสียงพูด · จำต่อผู้ใช้ */}
      <section className="card stack" data-testid="assistant-speak">
        <strong>{a.speakMode}</strong>
        <p className="help" style={{ margin: 0 }}>{a.speakHelp}</p>
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          {(["short", "full"] as const).map((m) => (
            <label key={m} className="check">
              <input type="radio" name="speak-mode" checked={(d.speak ?? "short") === m} data-testid={`speak-${m}`} onChange={() => void run(() => api("/chat/api/assistant/voice-speak", { method: "PUT", body: JSON.stringify({ mode: m }) }))} /> {m === "short" ? a.speakShort : a.speakFull}
            </label>
          ))}
        </div>
      </section>
      <VoiceStyleCard u={u} locale={locale} />
      {/* #kool-voice-short J: วิธีรับเสียง · จำต่อผู้ใช้ */}
      <section className="card stack" data-testid="assistant-input">
        <strong>{a.inputMode}</strong>
        <p className="help" style={{ margin: 0 }}>{a.inputHelp}</p>
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          {(["auto", "ptt"] as const).map((m) => (
            <label key={m} className="check">
              <input type="radio" name="input-mode" checked={(d.input ?? "auto") === m} data-testid={`input-${m}`} onChange={() => void run(() => api("/chat/api/assistant/voice-input", { method: "PUT", body: JSON.stringify({ mode: m }) }))} /> {m === "auto" ? a.inputAuto : a.inputPtt}
            </label>
          ))}
        </div>
      </section>
      {/* #kool-voice-short2 2: คำบรรยายสดใต้หุ่น · จำต่อผู้ใช้ */}
      <section className="card stack" data-testid="assistant-caption">
        <strong>{a.captionMode}</strong>
        <p className="help" style={{ margin: 0 }}>{a.captionHelp}</p>
        <label className="check">
          <input type="checkbox" checked={d.caption !== false} data-testid="caption-toggle" onChange={(e) => void run(() => api("/chat/api/assistant/voice-caption", { method: "PUT", body: JSON.stringify({ on: e.target.checked }) }))} /> {a.captionOn}
        </label>
      </section>
      <section className="card stack" data-testid="assistant-memory">
        <strong>{a.memory}</strong>
        <p className="help" style={{ margin: 0 }}>{a.memoryHelp}</p>
        {d.memory.minor && !d.memory.allowed ? (
          <p className="help" data-testid="memory-minor" style={{ margin: 0 }}>{a.minorOff}</p>
        ) : (
          <label className="check">
            <input
              type="checkbox"
              checked={d.memory.on}
              data-testid="memory-toggle"
              onChange={(e) => {
                const on = e.target.checked;
                if (on && !d.memory.consented) return setAskConsent(true);
                void run(() => api("/chat/api/assistant/memory", { method: "PUT", body: JSON.stringify({ on }) }));
              }}
            />{" "}
            {a.memoryOn}
          </label>
        )}
        {askConsent && (
          <div className="support-notice" data-testid="memory-consent">
            <strong>{a.consentTitle}</strong>
            <p style={{ margin: 0 }}>{a.consentBody}</p>
            <button
              className="btn btn-primary"
              onClick={() => {
                setAskConsent(false);
                void run(() => api("/chat/api/assistant/memory", { method: "PUT", body: JSON.stringify({ on: true, consent: true }) }));
              }}
            >
              {a.consentAccept}
            </button>
          </div>
        )}
        <strong>{a.remembered}</strong>
        {d.memory.notes.length === 0 && <p className="help" style={{ margin: 0 }}>{a.nothing}</p>}
        {d.memory.notes.map((n) => (
          <div key={n.id} className="row memory-note" style={{ gap: 8, alignItems: "center" }}>
            <span className="grow">{n.note}</span>
            <button type="button" className="btn-sm" onClick={() => void run(() => api(`/chat/api/assistant/memory/${n.id}`, { method: "DELETE" }))}>
              {a.remove}
            </button>
          </div>
        ))}
        {d.memory.notes.length > 0 && (
          <button type="button" className="btn-sm danger" data-testid="memory-clear" onClick={() => void run(() => api("/chat/api/assistant/memory", { method: "DELETE" }))}>
            {a.removeAll}
          </button>
        )}
        <p className="help" style={{ margin: 0 }}>{a.forgetHint}</p>
        {err && <p className="err">{err}</p>}
      </section>
    </div>
  );
}

/** #ixzy-voice: เสียงการ์ตูน/ปกติ + ลองฟัง · จำในเครื่อง · ลองฟังใช้คลิปหรือเสียงของเครื่อง (ไม่เรียกเซิร์ฟเวอร์ = ไม่กินโควตา) */
function VoiceStyleCard({ u, locale }: { u: UI; locale: string }) {
  const a = u.asst;
  const [style, setStyle] = useState<VoiceStyle>("cartoon");
  const [playing, setPlaying] = useState(false);
  const [none, setNone] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    setStyle(readVoiceStyle());
    if (typeof speechSynthesis !== "undefined") speechSynthesis.getVoices(); // โหลดรายชื่อเสียงไว้ก่อน
    return () => stop.current?.();
  }, []);
  const play = async (s: VoiceStyle) => {
    stop.current?.();
    setNone(false);
    if (callBusy()) return; // ไม่พูดทับสายที่คุยอยู่
    let dead = false;
    let cut = () => {};
    const mine = () => ((dead = true), cut());
    stop.current = mine;
    setPlaying(true);
    const device = async () => {
      const d = speakDevice(a.voiceSample, locale, s);
      if (!d) return setNone(true);
      cut = d.cancel;
      await d.done;
    };
    const url = s === "cartoon" ? clipUrl(a.voiceSample, locale) : null;
    if (url) {
      const el = new Audio(url);
      const ok = await new Promise<boolean>((r) => {
        cut = () => (el.pause(), r(true));
        el.onended = () => r(true);
        el.onerror = () => r(false);
        void el.play().catch(() => r(false));
      });
      if (!ok && !dead) await device();
    } else await device();
    if (stop.current === mine) {
      stop.current = null;
      setPlaying(false);
    }
  };
  return (
    <section className="card stack" data-testid="assistant-voice-style">
      <strong>{a.voiceStyle}</strong>
      <p className="help" style={{ margin: 0 }}>{a.voiceHelp}</p>
      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        {(["cartoon", "normal"] as const).map((m) => (
          <label key={m} className="check">
            <input
              type="radio"
              name="voice-style"
              checked={style === m}
              data-testid={`voice-${m}`}
              onChange={() => {
                setStyle(m);
                saveVoiceStyle(m);
                stop.current?.();
              }}
            />{" "}
            {m === "cartoon" ? a.voiceCartoon : a.voiceNormal}
          </label>
        ))}
      </div>
      <button type="button" className="btn" data-testid="voice-try" aria-pressed={playing} onClick={() => (playing ? stop.current?.() : void play(style))}>
        {playing ? a.voiceStop : a.voiceTry}
      </button>
      {none && <p className="help" role="status" style={{ margin: 0 }} data-testid="voice-none">{u.sup.voice.noVoice}</p>}
    </section>
  );
}
