"use client";
/**
 * วิดีโอคอลกับผู้ช่วย AI (#esport-ai-media ข้อ 2) — จอเต็มแบบสายโทร · ฟรี (ไม่ใช้ SFU/TURN · ทุกอย่างอยู่ในเครื่อง + API เดิม)
 * - หุ่นตัวใหญ่ ตา LED/ท่าทางตามสถานะ · คุยด้วยเสียงต่อเนื่อง (ระบบ ok18: ฟัง → ถอด → AI → พูด → ฟังต่อ)
 * - กล้องตัวเอง (ภาพเล็กมุมจอ) ขอสิทธิ์เมื่อกดเปิดเท่านั้น · ส่งภาพนิ่ง 1 เฟรมต่อคำถามเฉพาะตอนผู้ใช้พูด (ไม่ส่งวิดีโอต่อเนื่อง)
 * - ผู้เยาว์: คอลได้ แต่ไม่ส่งภาพกล้องให้ AI · นับนาทีต่อคน/วัน (tick ทุก 15 วิ) · ไม่บันทึกวิดีโอ/เสียง
 */
import { callBusy } from "@/lib/call-line";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { emotionEye, emotionGesture, eyeFor, type Emotion, type Gesture } from "@/components/RobotAvatar";
import { ExtLink } from "@/components/ExtLink";
import { RobotFace } from "@/components/RobotFace";
import { Icon } from "@/components/Icon";
import { HEARD_MS, useVoiceChat } from "./useVoiceChat";
import { SpeakerButton } from "@/components/SpeakerButton";
import { startOutput } from "@/lib/audio-output";
import { grabFrame, uploadMedia, type AskVoice, type Uploaded } from "./media";
import { markInCall } from "@/lib/back-layers";

const TICK_MS = 15_000;
const URL_RE = /(https?:\/\/[^\s<>"')]+|\/[a-z][\w\-./#?=&%]*)/gi;

/** ข้อความที่ลิงก์กดได้ (http/https เปิดแท็บใหม่ · พาธในแอปไปในแอป) — ไม่ใช้ HTML ดิบ */
function LinkedText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 0 ? (
          p
        ) : /^https?:/i.test(p) ? (
          <ExtLink key={i} raw={p} />
        ) : (
          <a key={i} href={`/chat${p}`}>{p}</a>
        ),
      )}
    </>
  );
}

async function post<T>(path: string, body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  return { ok: !!r?.ok, data: ((await r?.json().catch(() => ({}))) ?? {}) as T & { error?: string } };
}

export function AssistantCall(props: {
  u: UI;
  locale: string;
  name: string;
  cameraToAi: boolean;
  ensureNotice: () => Promise<boolean>;
  ask: (q: string, att?: Uploaded | null, voice?: AskVoice) => Promise<string | null>;
  onEnd: () => void;
  beforeStart?: () => void;
  state: "idle" | "typing" | "waiting" | "streaming" | "error";
  emotion: Emotion | null;
}) {
  const { u, locale, name, cameraToAi, ensureNotice, onEnd, beforeStart, state, emotion } = props;
  // #photo-viewer ข้อ 2: จอสายผู้ช่วยเปิดอยู่ = ปุ่มย้อนกลับของแอปพับไปพื้นหลัง ไม่วางสาย
  useEffect(() => markInCall(), []);
  const c = u.sup.call;
  const [left, setLeft] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cam, setCam] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [sent, setSent] = useState(0);
  const video = useRef<HTMLVideoElement | null>(null);
  const camStream = useRef<MediaStream | null>(null);
  const lastTick = useRef(0);
  const askRef = useRef(props.ask);
  askRef.current = props.ask;
  const camRef = useRef(false);
  camRef.current = cam;

  /** คำถามจากเสียง: กล้องเปิด + ส่งได้ → แนบภาพนิ่ง 1 เฟรมของตอนนี้ */
  const ask = useCallback(
    async (q: string, voice: AskVoice) => {
      let att: Uploaded | null = null;
      const v = video.current;
      if (camRef.current && cameraToAi && v && v.readyState >= 2) {
        try {
          att = await uploadMedia("frame", "camera.jpg", await grabFrame(v));
          setSent((n) => n + 1);
        } catch (x) {
          setErr(x instanceof Error ? x.message : "media_failed"); // ถึงเพดานภาพ/ผิดพลาด = ถามด้วยเสียงอย่างเดียว
        }
      }
      return askRef.current(q, att, voice);
    },
    [cameraToAi],
  );
  // #kool-voice-short H: โหมดเสียงพูด สั้น (ค่าเริ่ม) / เต็มเสมอ · จำต่อผู้ใช้ (ตั้งค่าผู้ช่วย) · สลับได้ในหน้านี้
  const [speakMode, setSpeakMode] = useState<"short" | "full">("short");
  // #kool-voice-short J: วิธีรับเสียง auto (ค่าเริ่ม) | ptt กดค้างแล้วพูด · จำต่อผู้ใช้
  const [inputMode, setInputMode] = useState<"auto" | "ptt">("auto");
  const [captionOn, setCaptionOn] = useState(true); // #kool-voice-short2 2: คำบรรยายสด (ตั้งค่าผู้ช่วย · ค่าเริ่ม เปิด)
  useEffect(() => {
    void api<{ speak?: "short" | "full"; input?: "auto" | "ptt"; caption?: boolean }>("/chat/api/assistant")
      .then((a) => (a.speak && setSpeakMode(a.speak), a.input && setInputMode(a.input), typeof a.caption === "boolean" && setCaptionOn(a.caption)))
      .catch(() => {});
  }, []);
  const fillers = [u.sup.voice.filler1, u.sup.voice.filler2, u.sup.voice.filler3];
  const voice = useVoiceChat({ lang: locale, speakMode, inputMode, fillers, ask, onError: (code) => setErr(code) });
  async function chooseInput(m: "auto" | "ptt") {
    setInputMode(m);
    await api("/chat/api/assistant/voice-input", { method: "PUT", body: JSON.stringify({ mode: m }) }).catch(() => {});
  }
  // J: ปุ่มกดค้างแล้วพูด — เมาส์/สัมผัส (pointer) + Space · เลื่อนนิ้วออกนอกปุ่ม/เสียโฟกัส = ยกเลิก
  const [outside, setOutside] = useState(false);
  const isOut = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  async function chooseMode(m: "short" | "full") {
    setSpeakMode(m);
    await api("/chat/api/assistant/voice-speak", { method: "PUT", body: JSON.stringify({ mode: m }) }).catch(() => {});
  }
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  const stopCam = useCallback(() => {
    camStream.current?.getTracks().forEach((t) => t.stop());
    camStream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const tick = useCallback(async () => {
    const now = Date.now();
    const sec = Math.round((now - lastTick.current) / 1000);
    lastTick.current = now;
    const r = await post<{ secondsLeft: number; ended: boolean }>("/chat/api/support/call/tick", { sec });
    if (!r.ok) return;
    setLeft(r.data.secondsLeft);
    if (r.data.ended) {
      setErr("call_daily_limit");
      voiceRef.current.stop();
      stopCam();
    }
  }, [stopCam]);

  // เริ่มสาย: ตรวจนาทีที่เหลือ → เริ่มฟังทันที (ผู้ใช้เพิ่งกดปุ่มวิดีโอคอล)
  useEffect(() => {
    if (callBusy()) return setErr("in_call"); // #call-stay: ไมค์เป็นของสายที่คุยอยู่
    let dead = false;
    beforeStart?.();
    void startOutput(true); // วิดีโอคอลกับผู้ช่วย = ลำโพงเป็นค่าเริ่มต้น (#esport-call-speaker)
    void (async () => {
      const r = await post<{ secondsLeft: number }>("/chat/api/support/call/start");
      if (dead) return;
      if (!r.ok) return setErr(r.data.error ?? "media_failed");
      setLeft(r.data.secondsLeft);
      lastTick.current = Date.now();
      void voiceRef.current.start();
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (left === null || err === "call_daily_limit") return;
    const t = setInterval(() => void tick(), TICK_MS);
    return () => clearInterval(t);
  }, [left === null, err, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openCam(mode: "user" | "environment") {
    stopCam();
    try {
      // ขอสิทธิ์กล้องตอนผู้ใช้กดเท่านั้น · ไม่มีเสียงในสตรีมนี้ (ไมค์อยู่ในระบบเสียงเดิม)
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: mode, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      camStream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
      setCam(true);
    } catch {
      setCam(false);
      setErr("camera_denied");
    }
  }
  async function toggleCam() {
    setErr(null);
    if (cam) {
      stopCam();
      setCam(false);
      return;
    }
    if (cameraToAi && !(await ensureNotice())) return; // แจ้งก่อนส่งภาพกล้องไป Anthropic ครั้งแรก
    await openCam(facing);
  }
  async function end() {
    voice.stop();
    stopCam();
    if (lastTick.current) await tick();
    onEnd();
  }
  useEffect(() => () => stopCam(), [stopCam]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && void end();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const eye =
    voice.phase === "listening" || voice.phase === "heard" ? "listen" : voice.phase === "transcribing" || (voice.phase === "thinking" && state !== "streaming") ? "think" : voice.phase === "speaking" ? (emotionEye(emotion) ?? "talk") : eyeFor(state === "typing" ? "idle" : state, emotion);
  const gesture: Gesture = voice.phase === "thinking" ? "tilt" : voice.phase === "speaking" ? emotionGesture(emotion) : "breathe";
  const mins = left === null ? null : Math.ceil(left / 60);
  const errText = err ? (u.sup.media.errors[err as keyof typeof u.sup.media.errors] ?? u.sup.voice.errors[err as keyof typeof u.sup.voice.errors] ?? u.sup.media.errors.media_failed) : null;

  return (
    <div className="asst-call" role="dialog" aria-modal="true" aria-label={`${c.start} · ${name}`} data-testid="asst-call-screen" data-phase={voice.phase} data-camera={cam ? "on" : "off"} data-input={inputMode} data-filler={voice.filler ?? undefined} data-echo={voice.echo}>
      <div className="asst-call-top">
        <strong>{name}</strong>
        {mins !== null && <span className="badge" data-testid="call-left">{c.left.replace("{m}", String(mins))}</span>}
        {voice.active && <span className="badge" data-testid="call-phase" data-phase={voice.phase}>{u.sup.voice[voice.phase as Exclude<typeof voice.phase, "off">]}</span>}
      </div>
      <div className="asst-call-robot">
        <RobotFace mode={eye} gesture={gesture} height={300} label={name} level={voice.phase === "speaking" ? voice.level : undefined} />
      </div>
      {/* #kool-voice-short2 2: คำบรรยายสด = ข้อความที่กำลังพูด (ใช้ <say>/ท่อนที่พูดอยู่ ไม่เรียก AI เพิ่ม) */}
      {captionOn && voice.caption && voice.phase === "speaking" && (
        <p className="asst-caption" data-testid="call-caption" aria-label={u.sup.voice.captionLabel}>
          {voice.caption}
        </p>
      )}
      {voice.echo === "off" && (
        <p className="asst-ptt-hint" data-testid="call-echo-off" role="status">
          {u.sup.voice.echoOff}
        </p>
      )}
      {/* #voice-ai-transcript-preview: คำที่ถอดได้ (สั้น ๆ ก่อนส่ง AI) · พูดใหม่ = ทิ้ง ไม่ส่ง · แตะคำ = ส่งเลย · ค้างไว้ระหว่าง AI คิด/ตอบ */}
      {voice.heard && (
        <div className="asst-heard" data-testid="call-heard" data-phase={voice.phase} aria-live="polite">
          {voice.phase === "heard" ? (
            <button type="button" className="asst-heard-text" onClick={voice.sendNow} title={u.sup.voice.tapToSend} aria-label={`${u.sup.voice.sendNow}: ${voice.heard}`} data-testid="call-heard-send">
              “{voice.heard}”
            </button>
          ) : (
            <span className="asst-heard-text">“{voice.heard}”</span>
          )}
          {voice.phase === "heard" && (
            <>
              <span className="asst-heard-bar" style={{ animationDuration: `${(window as unknown as { __voiceHeardMs?: number }).__voiceHeardMs ?? HEARD_MS}ms` }} aria-hidden="true" />
              <button type="button" className="btn btn-sm" onClick={voice.retry} data-testid="call-retry">
                <Icon name="mic" size={18} /> {u.sup.voice.retry}
              </button>
            </>
          )}
        </div>
      )}
      {/* #kool-voice-short D: ชุดคำตอบเต็มระหว่างพูดใจความ (ลิงก์กดได้ · เลื่อนได้) */}
      {voice.full && (
        <section className="asst-full" data-testid="call-full" aria-label={u.sup.voice.fullCard} tabIndex={0}>
          <LinkedText text={voice.full} />
        </section>
      )}
      {voice.active && (
        <div className="asst-call-actions">
          {(voice.phase === "thinking" || voice.phase === "speaking") && (
            <button type="button" className="btn btn-sm" onClick={voice.interrupt} data-testid="call-stop-speak">{u.sup.voice.stopSpeak}</button>
          )}
          {voice.full && (
            <button type="button" className="btn btn-sm" onClick={voice.readFull} data-testid="call-read-full">{u.sup.voice.readFull}</button>
          )}
          <span className="asst-mode" role="group" aria-label={u.asst.inputMode}>
            <button type="button" className="btn btn-sm" aria-pressed={inputMode === "auto"} onClick={() => void chooseInput("auto")} data-testid="call-input-auto">{u.sup.voice.inputAuto}</button>
            <button type="button" className="btn btn-sm" aria-pressed={inputMode === "ptt"} onClick={() => void chooseInput("ptt")} data-testid="call-input-ptt">{u.sup.voice.inputPtt}</button>
          </span>
          <span className="asst-mode" role="group" aria-label={u.asst.speakMode}>
            <button type="button" className="btn btn-sm" aria-pressed={speakMode === "short"} onClick={() => void chooseMode("short")} data-testid="call-mode-short">{u.sup.voice.modeShort}</button>
            <button type="button" className="btn btn-sm" aria-pressed={speakMode === "full"} onClick={() => void chooseMode("full")} data-testid="call-mode-full">{u.sup.voice.modeFull}</button>
          </span>
        </div>
      )}
      {voice.active && inputMode === "ptt" && (
        <div className="asst-ptt-wrap">
          <button
            type="button"
            className="asst-ptt"
            data-testid="call-ptt"
            data-holding={voice.holding || undefined}
            data-outside={(voice.holding && outside) || undefined}
            disabled={voice.phase === "transcribing"}
            aria-pressed={voice.holding}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button > 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setOutside(false);
              voice.pttPress();
            }}
            onPointerMove={(e) => voice.holding && setOutside(isOut(e))}
            onPointerUp={(e) => {
              voice.pttRelease(isOut(e));
              setOutside(false);
            }}
            onPointerCancel={() => (voice.pttRelease(true), setOutside(false))}
            onKeyDown={(e) => {
              if (e.key !== " ") return;
              e.preventDefault();
              if (!e.repeat) voice.pttPress();
            }}
            onKeyUp={(e) => {
              if (e.key !== " ") return;
              e.preventDefault();
              voice.pttRelease(false);
            }}
            onBlur={() => voice.pttRelease(true)}
          >
            <Icon name="mic" size={22} /> {voice.holding ? (outside ? u.sup.voice.releaseToCancel : u.sup.voice.releaseToSend) : u.sup.voice.holdToTalk}
          </button>
          <p className="asst-ptt-hint" data-testid="call-ptt-hint" role="status">
            {voice.hint === "short" ? u.sup.voice.pttTooShort : voice.holding ? u.sup.voice.slideCancel : u.sup.voice.ptt}
          </p>
        </div>
      )}
      <video ref={video} className="asst-call-self" playsInline muted hidden={!cam} aria-label={c.self} data-testid="call-self" style={{ transform: facing === "user" ? "scaleX(-1)" : undefined }} />
      <p className="asst-call-note" data-testid="call-note">
        {cameraToAi ? c.sendNote : c.minorNote}
        {sent > 0 && <span data-testid="frames-sent" data-n={sent} hidden />}
      </p>
      {errText && <p className="err" role="alert" data-testid="call-error">{errText}</p>}
      <div className="asst-call-bar">
        <SpeakerButton u={u} variant="icon" defaultSpeaker extraHint={u.audioOutHint.tts} />
        <button type="button" className={cam ? "ibtn ibtn-accent" : "ibtn"} aria-pressed={cam} aria-label={cam ? c.cameraOff : c.cameraOn} title={cam ? c.cameraOff : c.cameraOn} data-testid="call-camera" onClick={() => void toggleCam()} disabled={err === "call_daily_limit"}>
          <Icon name={cam ? "video-off" : "video"} />
        </button>
        {cam && (
          <button type="button" className="ibtn" aria-label={c.flip} title={c.flip} data-testid="call-flip" onClick={() => {
            const f = facing === "user" ? "environment" : "user";
            setFacing(f);
            void openCam(f);
          }}>
            <Icon name="camera" />
          </button>
        )}
        {!voice.active && err !== "call_daily_limit" && left !== null && (
          <button type="button" className="ibtn" aria-label={c.talk} title={c.talk} data-testid="call-talk" onClick={() => (setErr(null), void voice.start())}>
            <Icon name="mic" />
          </button>
        )}
        <button type="button" className="ibtn asst-call-end" aria-label={c.end} title={c.end} data-testid="call-end" onClick={() => void end()}>
          <Icon name="phone-off" />
        </button>
      </div>
    </div>
  );
}
