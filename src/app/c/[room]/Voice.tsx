"use client";
/**
 * ข้อความเสียง (#esport-voice-msg)
 * อัด: กดค้างปุ่มไมค์ = อัด · ปล่อย = ส่ง · เลื่อนซ้าย = ยกเลิก · เลื่อนขึ้น = ล็อก (อัดยาว ฟังก่อนส่ง/ลบได้) · ≤ 5 นาที · < 1 วิ ไม่ส่ง
 * ไฟล์: AAC/MP4 32 kbps เมื่ออัดได้ (เล่นได้ทุกเครื่อง) · ไม่งั้น Opus (webm/ogg) 24 kbps · ส่งผ่านระบบไฟล์ (ตรวจ magic bytes + เพดานต่อวัน + 90 วัน)
 * เล่น: ฟองเสียง (เล่น/หยุด · คลื่นเสียงลากเลื่อน · เวลา · 1x/1.5x/2x · จุดยังไม่ฟัง) · เล่นทีละคลิป · ถอดเป็นข้อความเมื่อกดเท่านั้น
 */
import { pickMime } from "@/lib/rec-mime";
import { callBusy, subscribeLine } from "@/lib/call-line";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { csrfToken } from "@/lib/api";
import { reportClientError } from "@/lib/client-errors";
import type { FileMeta } from "@/realtime/protocol";
import { Icon, IconButton } from "@/components/Icon";
import { LOCALE_NAMES, locales, type Locale } from "@/i18n/dict";
import { askedRecently, SttPairAsk } from "@/components/SttPairConsent";
import { LONG_PRESS_MS } from "./MsgSheet";
import { useOutsideClose } from "@/lib/use-outside-close";

export const VOICE_MAX_MS = 5 * 60_000;
const MIN_MS = 1000;
/** เพดานความยาว (E2E ย่นได้ด้วย window.__voiceMaxMs) */
const maxMsDefault = () => (globalThis as { __voiceMaxMs?: number }).__voiceMaxMs ?? VOICE_MAX_MS;
const WAVE_N = 48;

// ───────── ตัวช่วย ─────────
export const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const b64u = (a: Uint8Array) => btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => {
  try {
    return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
};
function shrinkWave(levels: number[]): Uint8Array {
  const out = new Uint8Array(WAVE_N);
  if (!levels.length) return out;
  for (let i = 0; i < WAVE_N; i++) {
    const a = Math.floor((i * levels.length) / WAVE_N);
    const b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / WAVE_N));
    let m = 0;
    for (let j = a; j < b && j < levels.length; j++) m = Math.max(m, levels[j]);
    out[i] = Math.min(255, Math.round(m * 255));
  }
  return out;
}

/** อัปโหลดคลิปเสียง (XHR) → key ของไฟล์ */
export function uploadVoice(room: string, blob: Blob, dur: number, wave: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/chat/api/files?room=${encodeURIComponent(room)}&voice=1&dur=${Math.round(dur)}&wave=${wave}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("x-csrf-token", csrfToken());
    xhr.onload = () => {
      let r: { key?: string; error?: string } = {};
      try {
        r = JSON.parse(xhr.responseText) as typeof r;
      } catch {
        // ไม่ใช่ JSON
      }
      if (xhr.status >= 200 && xhr.status < 300 && r.key) resolve(r.key);
      else reject(Object.assign(new Error(r.error ?? "upload_failed"), { status: xhr.status })); // status ไว้ใน log (#client-error-log)
    };
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.send(blob);
  });
}

// ───────── อัด ─────────
type Rec = { mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; t0: number; levels: number[]; ctx: AudioContext | null; timer: ReturnType<typeof setInterval> };
export interface VoiceClip {
  blob: Blob;
  dur: number;
  wave: string;
}

/** maxMs: เพดานความยาวของห้องนั้น (ห้องผู้ช่วย AI = 30 วิ ตามเพดานถอดเสียง) · ไม่ใส่ = 5 นาทีแบบข้อความเสียงปกติ */
export function VoiceRecorder({ u, disabled, onClip, onError, onRecording, maxMs: cap }: { u: UI; disabled?: boolean; onClip: (c: VoiceClip) => void; onError: (msg: string) => void; onRecording?: (on: boolean) => void; maxMs?: number }) {
  const maxMs = () => Math.min(cap ?? Infinity, maxMsDefault());
  const [mode, setMode] = useState<"idle" | "hold" | "locked" | "review">("idle");
  const [ms, setMs] = useState(0);
  const [bars, setBars] = useState<number[]>([]);
  const [hint, setHint] = useState<"cancel" | "lock" | null>(null);
  const [explain, setExplain] = useState(false);
  const [review, setReview] = useState<VoiceClip | null>(null);
  const rec = useRef<Rec | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  // #voice-cancel: นิ้วที่กดไมค์อยู่ · started = ไมค์พร้อมแล้ว · up = ปล่อยก่อนไมค์พร้อม · aborted = ระบบยกเลิกนิ้ว
  const press = useRef<{ at: number; started: boolean; up: boolean; aborted: boolean } | null>(null);
  const cancelBtn = useRef<HTMLButtonElement | null>(null);
  const [toast, setToast] = useState(false);
  const toastT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  /** เปลี่ยนโหมด + จำทันที (pointerup ที่มาก่อน render ถัดไปต้องเห็นโหมดใหม่) */
  const go = (m: typeof mode) => {
    modeRef.current = m;
    setMode(m);
  };
  // #typing-status: บอกห้องว่ากำลังอัดเสียง (กดค้าง/ล็อกอัด)
  const recRef = useRef(onRecording);
  recRef.current = onRecording;
  const recording = mode === "hold" || mode === "locked";
  useEffect(() => {
    recRef.current?.(recording);
  }, [recording]);

  useEffect(
    () => () => {
      stopTracks();
      clearTimeout(toastT.current);
    },
    [],
  );

  function stopTracks() {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx?.close().catch(() => {});
  }

  async function begin(): Promise<boolean> {
    // #call-stay: ไมค์เป็นของสายที่คุยอยู่ · อัดซ้อน = มือถือบางรุ่นตัดเสียงสาย
    if (callBusy()) {
      onError(u.callStay.noRec);
      return false;
    }
    let explained = false;
    try {
      explained = localStorage.getItem("mic-explained") === "1";
    } catch {
      // ไม่มี storage
    }
    if (!explained) {
      setExplain(true);
      return false;
    }
    const mime = pickMime();
    if (!mime) {
      reportClientError({ area: "voice", code: "recorder_unsupported" });
      onError(u.voiceUnsupported);
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    } catch (e) {
      // NotAllowedError = ผู้ใช้ไม่ให้สิทธิ์ · NotFoundError = ไม่มีไมค์ ฯลฯ (ชื่อชนิดเท่านั้น)
      reportClientError({ area: "voice", code: `mic:${e instanceof Error && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name.toLowerCase() : "unknown"}`, mime });
      onError(u.voiceMicDenied);
      return false;
    }
    // AAC ต้องบิตเรตสูงกว่า Opus เล็กน้อยให้ฟังชัดเท่ากัน (5 นาที ≈ 1.2 MB ยังต่ำกว่าเพดาน)
    const mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: mime.startsWith("audio/mp4") ? 32_000 : 24_000 });
    const r: Rec = { mr, stream, chunks: [], t0: Date.now(), levels: [], ctx: null, timer: setInterval(() => {}, 1000) };
    clearInterval(r.timer);
    try {
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      r.ctx = ctx;
      r.timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / buf.length) * 3);
        r.levels.push(level);
        const el = Date.now() - r.t0;
        setMs(el);
        setBars(r.levels.slice(-40));
        if (el >= maxMs()) void finish(modeRef.current === "hold");
      }, 100);
    } catch {
      r.timer = setInterval(() => {
        const el = Date.now() - r.t0;
        setMs(el);
        if (el >= maxMs()) void finish(modeRef.current === "hold");
      }, 100);
    }
    mr.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    mr.start(250);
    rec.current = r;
    setMs(0);
    setBars([]);
    return true;
  }

  /** send=true ส่งเลย · false = ไปหน้าฟังก่อนส่ง */
  async function finish(send: boolean) {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    const dur = Date.now() - r.t0;
    const stopped = new Promise<void>((res) => (r.mr.onstop = () => res()));
    if (r.mr.state !== "inactive") r.mr.stop();
    await stopped;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx?.close().catch(() => {});
    setHint(null);
    if (dur < MIN_MS) {
      go("idle");
      onError(u.voiceTooShort);
      return;
    }
    const clip = { blob: new Blob(r.chunks, { type: r.mr.mimeType.split(";")[0] }), dur: Math.min(dur, maxMs()), wave: b64u(shrinkWave(r.levels)) };
    if (send) {
      go("idle");
      onClip(clip);
    } else {
      setReview(clip);
      go("review");
    }
  }

  /** ยกเลิก = ทิ้งเสียงทันที ปิดไมค์ ไม่อัปโหลด ไม่ส่ง · ไม่ถามยืนยัน · บอก "ยกเลิกแล้ว" สั้น ๆ */
  function cancel(say = true) {
    press.current = null;
    start.current = null;
    const r = rec.current;
    rec.current = null;
    if (r) {
      r.mr.onstop = null;
      if (r.mr.state !== "inactive") r.mr.stop();
      clearInterval(r.timer);
      r.stream.getTracks().forEach((t) => t.stop());
      void r.ctx?.close().catch(() => {});
    }
    setReview(null);
    setHint(null);
    go("idle");
    if (say) {
      setToast(true);
      clearTimeout(toastT.current);
      toastT.current = setTimeout(() => setToast(false), 1500);
    }
  }
  const overCancel = (x: number, y: number) => {
    const b = cancelBtn.current?.getBoundingClientRect();
    return !!b && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  };
  const cancelLabel = (
    <>
      <Icon name="trash" size={18} /> <span>{u.cancel}</span>
    </>
  );
  const toastEl = toast && (
    <span className="voice-toast" role="status">
      {u.voiceCancelled}
    </span>
  );

  if (explain) {
    return (
      <div className="voice-explain" role="dialog" aria-label={u.voiceRecord}>
        <p>{u.voiceMicWhy}</p>
        <div className="row">
          <button type="button" className="btn-sm" onClick={() => setExplain(false)}>{u.cancel}</button>
          <button
            type="button"
            className="btn-sm primary"
            onClick={async () => {
              try {
                localStorage.setItem("mic-explained", "1");
              } catch {
                // ไม่มี storage
              }
              setExplain(false);
              // ขอสิทธิ์เลยตอนนี้ (มี user gesture) แล้วปิดไมค์ทันที
              try {
                const s = await navigator.mediaDevices.getUserMedia({ audio: true });
                s.getTracks().forEach((t) => t.stop());
                onError(u.voiceHold);
              } catch {
                onError(u.voiceMicDenied);
              }
            }}
          >
            {u.voiceAllowMic}
          </button>
        </div>
      </div>
    );
  }

  if (mode === "locked" || mode === "review") {
    return (
      <div className="voice-panel" data-mode={mode}>
        <button type="button" className="voice-cancel" aria-label={mode === "locked" ? u.voiceCancelRec : u.voiceDelete} onClick={() => cancel()}>
          {cancelLabel}
        </button>
        {mode === "locked" ? (
          <>
            <span className="rec-dot" aria-hidden />
            <span className="voice-time">{clock(ms)}</span>
            <span className="voice-live" aria-hidden>
              {bars.map((b, i) => (
                <i key={i} style={{ height: `${Math.max(8, b * 100)}%` }} />
              ))}
            </span>
            <IconButton name="square" label={u.voiceStop} onClick={() => void finish(false)} />
          </>
        ) : (
          review && <ClipPreview u={u} clip={review} />
        )}
        <IconButton
          name="send-d"
          label={u.voiceSend}
          variant="accent"
          onClick={async () => {
            if (mode === "locked") return void finish(true);
            if (review) onClip(review);
            setReview(null);
            go("idle");
          }}
        />
      </div>
    );
  }


  return (
    <>
      {toastEl}
      {mode === "hold" && (
        <div className="voice-hold" aria-live="polite">
          {/* #voice-cancel: แตะด้วยอีกนิ้ว หรือลากนิ้วจากไมค์มาปล่อยบนปุ่ม = ยกเลิก */}
          <button ref={cancelBtn} type="button" className={hint === "cancel" ? "voice-cancel on" : "voice-cancel"} aria-label={u.voiceCancelRec} onClick={() => cancel()}>
            {cancelLabel}
          </button>
          <span className="rec-dot" aria-hidden />
          <span className="voice-time">{clock(ms)}</span>
          <span className="voice-live" aria-hidden>
            {bars.map((b, i) => (
              <i key={i} style={{ height: `${Math.max(8, b * 100)}%` }} />
            ))}
          </span>
          <span className={hint === "cancel" ? "voice-hint slide on" : "voice-hint slide"}>‹ {u.voiceSlideCancel}</span>
          <span className={hint === "lock" ? "voice-hint lock on" : "voice-hint lock"}>
            <Icon name="lock" size={16} /> {u.voiceSlideLock}
          </span>
        </div>
      )}
      <button
        type="button"
        className={mode === "hold" ? "ibtn ibtn-accent mic-btn recording" : "ibtn ibtn-accent mic-btn"}
        aria-label={u.voiceRecord}
        title={u.voiceHold}
        disabled={disabled}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={async (e) => {
          if (e.button !== 0 || modeRef.current !== "idle" || press.current) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // pointer หมดไปแล้ว — อัดต่อได้ (ปล่อยนิ้ว = pointerup ปกติ)
          }
          start.current = { x: e.clientX, y: e.clientY };
          const p = { at: Date.now(), started: false, up: false, aborted: false };
          press.current = p;
          const ok = await begin();
          if (press.current === p) p.started = true;
          if (!ok) {
            if (press.current === p) press.current = null;
            return;
          }
          // #voice-cancel: ถูกยกเลิกระหว่างรอไมค์ = ปิดไมค์ทันที · ปล่อยนิ้วก่อนไมค์พร้อม = อัดแบบไม่ต้องกดค้าง (เดิมค้างอัดโดยไม่มีปุ่มหยุด)
          if (press.current !== p || p.aborted) return cancel(false);
          if (p.up) {
            press.current = null;
            return go("locked");
          }
          go("hold");
        }}
        onPointerMove={(e) => {
          if (modeRef.current !== "hold" || !start.current) return;
          const dx = e.clientX - start.current.x;
          const dy = e.clientY - start.current.y;
          setHint(overCancel(e.clientX, e.clientY) || dx < -40 ? "cancel" : dy < -40 ? "lock" : null);
          if (dx < -90 && !overCancel(e.clientX, e.clientY)) cancel();
          else if (dy < -80) {
            setHint(null);
            press.current = null;
            go("locked");
          }
        }}
        onPointerUp={(e) => {
          const p = press.current;
          start.current = null;
          if (p && !p.started) {
            p.up = true; // ไมค์ยังไม่พร้อม → ไปโหมดล็อกเมื่อพร้อม
            return;
          }
          press.current = null;
          if (modeRef.current !== "hold") return;
          if (overCancel(e.clientX, e.clientY)) return cancel();
          // แตะสั้น (ไม่ได้กดค้าง) = อัดต่อแบบไม่ต้องกดค้าง มีปุ่มยกเลิก/ส่ง (แทน "สั้นเกินไป")
          if (p && Date.now() - p.at < MIN_MS) {
            setHint(null);
            return go("locked");
          }
          void finish(true);
        }}
        onPointerCancel={() => {
          const p = press.current;
          if (p && !p.started) p.aborted = true;
          else if (modeRef.current === "hold") cancel();
        }}
        onKeyDown={(e) => {
          // คีย์บอร์ด: Enter/Space = เริ่มอัดแบบล็อก (กดส่ง/ลบเอง)
          if ((e.key === "Enter" || e.key === " ") && mode === "idle") {
            e.preventDefault();
            void begin().then((ok) => ok && go("locked"));
          }
        }}
      >
        <Icon name="mic" />
      </button>
    </>
  );
}

function ClipPreview({ u, clip }: { u: UI; clip: VoiceClip }) {
  const [url] = useState(() => URL.createObjectURL(clip.blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <Player u={u} src={url} blob={clip.blob} dur={clip.dur} wave={clip.wave} id={`preview:${url}`} ext={clip.blob.type.includes("mp4") ? "m4a" : clip.blob.type.includes("ogg") ? "ogg" : "webm"} />;
}

// ───────── เล่น ─────────
/**
 * #esport-voice-play-bug — เล่นไม่ได้แยกตามสาเหตุ · ล้มแล้วคืนไอคอน/ตำแหน่ง · ลองใหม่ได้ · ส่งรหัสเข้า log
 * - ต้นเหตุเดิม: CSP ไม่มี media-src → blob: ถูกบล็อก (แก้ใน server/security.ts) แต่ตัวเล่นยังต้องทนสาเหตุอื่นด้วย
 * - ชนิดไฟล์ที่เครื่องเล่นในตัวไม่รองรับ (เช่น WebM บน iPhone รุ่นเก่า) → ถอดรหัสเองด้วย Web Audio แล้วเล่นแทน
 */
export type PlayErr = "load_expired" | "load_http" | "load_offline" | "media_format" | "media_decode" | "media_network" | "play_blocked" | "play_failed";
class PlayError extends Error {
  constructor(public code: PlayErr) {
    super(code);
  }
}
let current: { pause(): void } | null = null; // เล่นได้ทีละคลิป
type Loaded = { url: string; blob: Blob };
const clips = new Map<string, Promise<Loaded>>();
function loadClip(key: string): Promise<Loaded> {
  if (!clips.has(key)) {
    const p = fetch(`/chat/api/files/${key}`)
      .catch(() => {
        throw new PlayError("load_offline");
      })
      .then(async (r) => {
        if (!r.ok) throw new PlayError(r.status === 410 || r.status === 404 ? "load_expired" : "load_http");
        const blob = await r.blob();
        // ได้ HTML/JSON แทนเสียง (เช่นหน้า error/แคช) = โหลดผิด ไม่ใช่ไฟล์เสียงเสีย
        if (!blob.size || !/^audio\//.test(blob.type)) throw new PlayError("load_http");
        return { url: URL.createObjectURL(blob), blob };
      });
    p.catch(() => clips.delete(key));
    clips.set(key, p);
  }
  return clips.get(key)!;
}
function forgetClip(key: string) {
  const p = clips.get(key);
  clips.delete(key);
  void p?.then((c) => URL.revokeObjectURL(c.url)).catch(() => {});
}
const extOf = (key: string) => key.match(/\.(webm|ogg|m4a)$/)?.[1] ?? "";
/** ส่งรหัสข้อผิดพลาดเข้า log (ไม่มีเนื้อเสียง/ข้อความ) · ไม่สนผล */
export function logPlayError(code: PlayErr, ext: string) {
  try {
    reportClientError({ area: "voice_play", code, mime: ext ? ({ webm: "audio/webm", ogg: "audio/ogg", m4a: "audio/mp4" } as Record<string, string>)[ext] : null });
  } catch {
    // ไม่มี fetch/ออฟไลน์
  }
}
function mediaErr(a: HTMLAudioElement): PlayErr {
  const c = a.error?.code;
  return c === 4 ? "media_format" : c === 3 ? "media_decode" : c === 2 ? "media_network" : "play_failed";
}

/** เครื่องเล่นสำรอง: ถอดรหัสทั้งคลิปด้วย Web Audio (ใช้เมื่อ <audio> เปิดชนิดนี้ไม่ได้) */
interface Clip {
  readonly paused: boolean;
  readonly duration: number;
  currentTime: number;
  playbackRate: number;
  play(): Promise<void>;
  pause(): void;
  dispose(): void;
  /** true = ถอดรหัสเองแล้ว (ไม่ต้องลองสำรองซ้ำ) */
  readonly webAudio?: boolean;
}
async function webAudioClip(blob: Blob, ev: { play(): void; pause(): void; ended(): void; time(t: number): void }): Promise<Clip> {
  const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) throw new PlayError("media_format");
  const ctx = new AC();
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  } catch {
    void ctx.close().catch(() => {});
    throw new PlayError("media_format");
  }
  let src: AudioBufferSourceNode | null = null;
  let offset = 0;
  let startedAt = 0;
  let rate = 1;
  let timer: ReturnType<typeof setInterval> | null = null;
  const now = () => (src ? Math.min(buf.duration, offset + (ctx.currentTime - startedAt) * rate) : offset);
  const stop = (keep: boolean) => {
    if (!src) return;
    const t = now();
    src.onended = null;
    try {
      src.stop();
    } catch {
      // หยุดไปแล้ว
    }
    src = null;
    if (timer) clearInterval(timer);
    timer = null;
    offset = keep ? t : 0;
  };
  const clip: Clip = {
    webAudio: true,
    get paused() {
      return !src;
    },
    get duration() {
      return buf.duration;
    },
    get currentTime() {
      return now();
    },
    set currentTime(t: number) {
      const playing = !!src;
      stop(true);
      offset = Math.max(0, Math.min(buf.duration, t));
      if (playing) void clip.play();
    },
    get playbackRate() {
      return rate;
    },
    set playbackRate(r: number) {
      const playing = !!src;
      stop(true);
      rate = r;
      if (playing) void clip.play();
    },
    async play() {
      if (src) return;
      await ctx.resume().catch(() => {});
      if (offset >= buf.duration) offset = 0;
      src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.connect(ctx.destination);
      src.onended = () => {
        src = null;
        if (timer) clearInterval(timer);
        timer = null;
        offset = 0;
        ev.ended();
      };
      startedAt = ctx.currentTime;
      src.start(0, offset);
      timer = setInterval(() => ev.time(now()), 200);
      ev.play();
    },
    pause() {
      if (!src) return;
      stop(true);
      ev.pause();
    },
    dispose() {
      stop(false);
      void ctx.close().catch(() => {});
    },
  };
  return clip;
}

const SPEEDS = [1, 1.5, 2];

function Player({ u, src, blob, load, onReset, dur, wave, id, ext = "", onPlayed }: { u: UI; src?: string; blob?: Blob; load?: () => Promise<Loaded>; onReset?: () => void; dur: number; wave: string; id: string; ext?: string; onPlayed?: () => void }) {
  const clip = useRef<Clip | null>(null);
  const starting = useRef(false); // ระหว่าง play() ให้ catch ของ start() ตัดสินเอง (ไม่ให้ onerror ชิงล้มก่อนลองสำรอง)
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [err, setErr] = useState<PlayErr | "in_call" | null>(null);
  const playedRef = useRef(onPlayed);
  playedRef.current = onPlayed;
  const peaks = unb64u(wave);
  const bars = peaks.length ? [...peaks] : Array.from({ length: WAVE_N }, () => 60);
  const total = dur / 1000;

  /** ล้ม = คืนไอคอน/ตำแหน่ง · ทิ้งตัวเล่นเดิม (ลองใหม่จะโหลดใหม่) · ส่งรหัสเข้า log */
  function fail(code: PlayErr) {
    clip.current?.dispose();
    clip.current = null;
    setPlaying(false);
    setBusy(false);
    setPos(0);
    setErr(code);
    onReset?.();
    logPlayError(code, ext);
  }
  const events = {
    play: () => {
      setPlaying(true);
      playedRef.current?.();
    },
    pause: () => setPlaying(false),
    ended: () => {
      setPlaying(false);
      setPos(0);
    },
    time: (t: number) => setPos(t),
  };

  function elementClip(url: string): Promise<Clip> {
    const a = new Audio();
    a.preload = "auto";
    a.ontimeupdate = () => events.time(a.currentTime);
    a.onended = events.ended;
    a.onpause = events.pause;
    a.onplaying = events.play; // "playing" = เสียงออกจริง (ไม่ใช่ "play" ที่ยิงก่อนรู้ว่าเปิดไฟล์ได้)
    const wrap: Clip = {
      get paused() {
        return a.paused;
      },
      get duration() {
        return Number.isFinite(a.duration) ? a.duration : total;
      },
      get currentTime() {
        return a.currentTime;
      },
      set currentTime(t: number) {
        a.currentTime = t;
      },
      get playbackRate() {
        return a.playbackRate;
      },
      set playbackRate(r: number) {
        a.playbackRate = r;
      },
      play: () => a.play(),
      pause: () => a.pause(),
      dispose: () => {
        a.onerror = a.onpause = a.onplaying = a.onended = a.ontimeupdate = null;
        a.pause();
        a.removeAttribute("src");
      },
    };
    a.onerror = () => {
      if (clip.current === wrap && !starting.current) fail(mediaErr(a));
    };
    a.src = url;
    return Promise.resolve(wrap);
  }

  async function ensure(): Promise<Clip | null> {
    if (clip.current) return clip.current;
    try {
      const got = src ? { url: src, blob: blob! } : await load!();
      const type = got.blob?.type ?? "";
      const probe = document.createElement("audio");
      // <audio> บอกตรง ๆ ว่าเปิดชนิดนี้ไม่ได้ → ถอดรหัสเองทันที (ไม่ต้องรอ error)
      clip.current = type && probe.canPlayType(type) === "" && got.blob ? await webAudioClip(got.blob, events) : await elementClip(got.url);
      return clip.current;
    } catch (e) {
      fail(e instanceof PlayError ? e.code : "play_failed");
      return null;
    }
  }
  useEffect(
    () => () => {
      clip.current?.dispose();
    },
    [],
  );
  // สายเริ่มระหว่างฟัง = หยุดคลิป (เสียงคลิปไม่ปนเข้าสาย)
  useEffect(
    () =>
      subscribeLine(() => {
        if (callBusy() && clip.current && !clip.current.paused) clip.current.pause();
      }),
    [],
  );

  const start = async () => {
    if (callBusy()) return setErr("in_call");
    setErr(null);
    setBusy(true);
    const c = await ensure();
    if (!c) return;
    if (current && current !== c) current.pause();
    current = c;
    c.playbackRate = speed;
    starting.current = true;
    try {
      await c.play();
      starting.current = false;
      setBusy(false);
    } catch (e) {
      starting.current = false;
      const name = (e as { name?: string })?.name;
      if (name === "AbortError") return setBusy(false); // ถูกหยุด/เปลี่ยนคลิประหว่างโหลด — ไม่ใช่ความผิดพลาด
      if (name === "NotAllowedError") return fail("play_blocked");
      // NotSupportedError: <audio> เปิดไม่ได้ → ลองถอดรหัสเองก่อนยอมแพ้
      const got = src ? { url: src, blob: blob! } : await load!().catch(() => null);
      if (name === "NotSupportedError" && got?.blob && !c.webAudio) {
        try {
          c.dispose();
          const w = await webAudioClip(got.blob, events);
          clip.current = w;
          current = w;
          w.playbackRate = speed;
          await w.play();
          setBusy(false);
          return;
        } catch (e2) {
          return fail(e2 instanceof PlayError ? e2.code : "media_format");
        }
      }
      fail(name === "NotSupportedError" ? "media_format" : "play_failed");
    }
  };
  const toggle = async () => {
    if (clip.current && !clip.current.paused) return clip.current.pause();
    await start();
  };
  const touch = useRef<{ t: number; x: number; drag: boolean } | null>(null);
  const seek = async (clientX: number, el: HTMLElement) => {
    const c = await ensure();
    if (!c) return;
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    c.currentTime = f * (c.duration || total);
    setPos(c.currentTime);
  };
  const frac = total ? Math.min(1, pos / total) : 0;
  const msg = err && { load_expired: u.fileGone, load_offline: u.voiceErrOffline, load_http: u.voiceErrLoad, media_network: u.voiceErrOffline, media_format: u.voiceErrFormat, media_decode: u.voiceErrFormat, play_blocked: u.voiceErrBlocked, play_failed: u.voiceCannotPlay, in_call: u.callStay.noPlay }[err];

  return (
    <div className="voice-player" data-id={id} data-error={err ?? undefined} onClick={(e) => e.stopPropagation()}>
      <IconButton name={playing ? "pause" : "play"} label={playing ? u.voicePause : u.voicePlay} variant="accent" disabled={busy && !playing} onClick={() => void toggle()} />
      <div
        className="voice-wave"
        role="slider"
        aria-label={u.voiceSeek}
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(pos)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          // #msg-forward: นิ้ว = รอดูก่อน (แตะสั้น = เลื่อนตำแหน่งตอนยกนิ้ว · กดค้าง = แผ่นตัวเลือกข้อความ ไม่ขยับเสียง)
          if (e.pointerType === "touch") {
            touch.current = { t: performance.now(), x: e.clientX, drag: false };
            return;
          }
          void seek(e.clientX, e.currentTarget);
        }}
        onPointerMove={(e) => {
          if (!e.buttons) return;
          const d = touch.current;
          if (d && !d.drag) {
            if (Math.abs(e.clientX - d.x) <= 10) return;
            d.drag = true;
          }
          void seek(e.clientX, e.currentTarget);
        }}
        onPointerUp={(e) => {
          const d = touch.current;
          touch.current = null;
          if (d && !d.drag && performance.now() - d.t < LONG_PRESS_MS) void seek(e.clientX, e.currentTarget);
        }}
        onPointerCancel={() => (touch.current = null)}
        onKeyDown={async (e) => {
          const c = await ensure();
          if (!c) return;
          if (e.key === "ArrowRight") c.currentTime = Math.min(total, c.currentTime + 5);
          if (e.key === "ArrowLeft") c.currentTime = Math.max(0, c.currentTime - 5);
        }}
      >
        {bars.map((b, i) => (
          <i key={i} className={i / bars.length < frac ? "on" : undefined} style={{ height: `${Math.max(10, (b / 255) * 100)}%` }} />
        ))}
      </div>
      <span className="voice-time">{clock((playing || pos ? pos : total) * 1000)}</span>
      <button
        type="button"
        className="voice-speed"
        aria-label={u.voiceSpeed}
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(next);
          if (clip.current) clip.current.playbackRate = next;
        }}
      >
        {speed}x
      </button>
      {err && (
        <p className="voice-err" role="alert">
          <span>{msg}</span>
          {err !== "load_expired" && (
            <button type="button" className="tr-link" onClick={() => void start()}>
              {u.voiceRetry}
            </button>
          )}
        </p>
      )}
    </div>
  );
}

/** #stt-spoken-lang: เจ้าของเสียงถอดใหม่เป็นภาษาอื่น (จาก WebSocket ของห้อง) → คำถอดที่เปิดอยู่โหลดใหม่ · detail = key ไฟล์ */
export const TRANSCRIPT_EVENT = "voice:transcript";

/** ฟองข้อความเสียงในแชท */
export function VoiceBubble({ u, f, mine, hidden, room }: { u: UI; f: FileMeta; mine: boolean; hidden: boolean; room: string }) {
  const heardKey = `heard:${f.key}`;
  const [heard, setHeard] = useState(true);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // #stt-correct: เจ้าของเสียงแก้คำถอด · ครั้งแรกถามยินยอมเก็บคู่ (ไม่บังคับ · ค่าเริ่ม = ไม่เก็บ)
  const [edited, setEdited] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  // #stt-spoken-lang: เลือกภาษาที่พูดจริงแล้วถอดใหม่ · confirm = เคยแก้คำเองไว้ → ถามก่อนทับ
  const [lang, setLang] = useState<string | null>(null);
  // #stt-room-accuracy: คำดิบก่อนปรับโดย AI · แตะป้ายเพื่อสลับดู
  const [raw, setRaw] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [pickLang, setPickLang] = useState(false);
  const langBox = useRef<HTMLDivElement | null>(null);
  useOutsideClose(pickLang, () => setPickLang(false), [langBox]);
  const [confirm, setConfirm] = useState<Locale | null>(null);
  const reload = useRef<() => void>(() => {});
  const shown = text !== null;
  useEffect(() => {
    if (!shown) return;
    const on = (e: Event) => (e as CustomEvent<string>).detail === f.key && reload.current();
    window.addEventListener(TRANSCRIPT_EVENT, on);
    return () => window.removeEventListener(TRANSCRIPT_EVENT, on);
  }, [shown, f.key]);
  useEffect(() => {
    try {
      setHeard(mine || localStorage.getItem(heardKey) === "1");
    } catch {
      setHeard(true);
    }
  }, [heardKey, mine]);
  if (hidden) return <div className="voice-bubble off help">{u.fileHiddenStranger}</div>;
  if (f.gone || !f.voice) return <div className="voice-bubble off help">🎤 {u.fileGone}</div>;
  const transcribe = async (redo?: { lang: Locale; replace?: boolean }, quiet = false) => {
    if (!quiet) {
      setBusy(true);
      setNote(null);
      setConfirm(null);
    }
    try {
      const r = await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/transcribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
        body: JSON.stringify({ key: f.key, ...redo }),
      });
      const j = (await r.json()) as { text?: string; error?: string; edited?: boolean; lang?: string | null; raw?: string | null };
      if (typeof j.text === "string") {
        setText(j.text || u.voiceNoSpeech);
        setEdited(!!j.edited);
        setLang(j.lang ?? null);
        setRaw(j.raw ?? null);
        if (redo) {
          setPickLang(false);
          setAsk(false);
          setNote(u.speechLang.next.replace("{lang}", LOCALE_NAMES[redo.lang]));
        }
      } else if (redo && j.error === "transcript_edited") setConfirm(redo.lang);
      else if (!quiet) setNote(j.error === "transcribe_redo_limit" ? u.speechLang.limit : j.error === "transcribe_quota" ? u.voiceTranscribeQuota : j.error === "transcribe_user_limit" ? u.voiceTranscribeUserLimit : u.error);
    } catch {
      if (!quiet) setNote(u.error);
    }
    if (!quiet) setBusy(false);
  };
  reload.current = () => void (draft === null && !busy && transcribe(undefined, true));
  const saveFix = async (value: string) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/transcribe/correct`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
        body: JSON.stringify({ key: f.key, text: value }),
      });
      const j = (await r.json()) as { text?: string; edited?: boolean; stored?: boolean; ask_consent?: boolean };
      if (!r.ok || typeof j.text !== "string") throw new Error();
      setText(j.text);
      setEdited(!!j.edited);
      if (j.edited) setRaw(null);
      setDraft(null);
      if (j.stored) setNote(u.sttPairSaved);
      setAsk(!!j.ask_consent && !askedRecently());
    } catch {
      setNote(u.error);
    }
    setBusy(false);
  };
  return (
    <div className="voice-bubble">
      <Player
        u={u}
        load={() => loadClip(f.key)}
        onReset={() => forgetClip(f.key)}
        ext={extOf(f.key)}
        dur={f.voice.dur}
        wave={f.voice.wave}
        id={f.key}
        onPlayed={() => {
          setHeard(true);
          try {
            localStorage.setItem(heardKey, "1");
          } catch {
            // ไม่มี storage
          }
        }}
      />
      {!heard && <span className="dot voice-unheard" aria-label={u.voiceUnheard} title={u.voiceUnheard} />}
      <div className="voice-text">
        {draft !== null ? (
          <form
            className="voice-fix"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) void saveFix(draft);
            }}
          >
            <textarea aria-label={u.voiceFixLabel} value={draft} maxLength={4000} rows={2} autoFocus data-testid="voice-fix-input" onChange={(e) => setDraft(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-sm btn-primary" disabled={busy || !draft.trim()} data-testid="voice-fix-save">
                {u.voiceFixSave}
              </button>
              <button type="button" className="btn-sm" onClick={() => setDraft(null)}>
                {u.voiceFixCancel}
              </button>
            </div>
          </form>
        ) : text !== null ? (
          <p className="voice-transcript" data-testid="voice-transcript">
            <span className="tr-tag">{u.voiceTranscriptTag}</span> {raw && showRaw ? raw : text}
            {raw && (
              <>
              <button type="button" className="tr-link" data-testid="voice-raw" aria-pressed={showRaw} onClick={(e) => (e.stopPropagation(), setShowRaw(!showRaw))}>
                {" "}
                {showRaw ? u.voiceShowFixed : u.voiceAiFixed}
              </button>
                {mine && " · "}
              </>
            )}
            {edited && <span className="help" data-testid="voice-fixed-tag"> · {u.voiceFixedTag}</span>}
            {mine && (
              <button type="button" className="tr-link" data-testid="voice-fix" onClick={(e) => (e.stopPropagation(), setDraft(text === u.voiceNoSpeech ? "" : text))}>
                {" "}
                {u.voiceFixText}
              </button>
            )}
          </p>
        ) : (
          <button type="button" className="tr-link" disabled={busy} onClick={(e) => (e.stopPropagation(), void transcribe())}>
            {busy ? u.voiceTranscribing : u.voiceShowText}
          </button>
        )}
        {mine && text !== null && draft === null && (
          <div className="voice-lang" ref={langBox} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="tr-link" aria-expanded={pickLang} data-testid="voice-lang" onClick={() => (setPickLang(!pickLang), setConfirm(null))}>
              {u.speechLang.wrong}
            </button>
            {pickLang && (
              <div className="voice-lang-row" role="group" aria-label={u.speechLang.pick}>
                {locales.map((l) => (
                  <button key={l} type="button" lang={l} disabled={busy || l === lang} aria-pressed={l === lang} data-testid={`voice-lang-${l}`} onClick={() => (edited ? setConfirm(l) : void transcribe({ lang: l }))}>
                    {LOCALE_NAMES[l]}
                  </button>
                ))}
              </div>
            )}
            {pickLang && busy && <p className="help" role="status">{u.voiceTranscribing}</p>}
            {pickLang && confirm && !busy && (
              <div className="voice-lang-ask" role="alert" data-hold data-testid="voice-lang-ask">
                <p>{u.speechLang.replace}</p>
                <button type="button" className="btn-sm btn-primary" onClick={() => void transcribe({ lang: confirm, replace: true })}>
                  {u.speechLang.redo.replace("{lang}", LOCALE_NAMES[confirm])}
                </button>
                <button type="button" className="btn-sm" onClick={() => setConfirm(null)}>
                  {u.voiceFixCancel}
                </button>
              </div>
            )}
          </div>
        )}
        {note && <span className="help" role="status"> · {note}</span>}
        {ask && text !== null && <SttPairAsk u={u} onAgree={() => saveFix(text).then(() => setAsk(false))} onClose={() => setAsk(false)} />}
      </div>
    </div>
  );
}
