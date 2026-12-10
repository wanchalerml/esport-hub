"use client";
/**
 * โหมดคุยด้วยเสียงกับแอดมิน AI (#esport-ai-voice): กดครั้งเดียว → ฟัง → ถอดเสียง → ส่ง AI → พูดตอบ → ฟังต่อ · กดหยุดได้ทุกเมื่อ
 * - ขอสิทธิ์ไมค์หลังผู้ใช้กดเท่านั้น · ตัดช่วงพูดด้วยระดับเสียง (เงียบ ~1.1 วิหลังพูด = จบ · ยาวสุด 15 วิ)
 * - เสียงตอบ: เซิร์ฟเวอร์คืนไฟล์ (Workers AI MeloTTS · en/zh/ko) หรือ 204 = speechSynthesis ของเบราว์เซอร์ (ไทย/ลาว · โควตาใกล้เต็ม)
 * - ตา talk ขยับตามระดับเสียงที่เล่นจริง (ไฟล์ = AnalyserNode · เบราว์เซอร์พูด = จังหวะคำ onboundary)
 * - ไฟล์เสียงไม่เก็บ: ส่งไปถอดแล้วทิ้ง
 * - "หยุดตอบ" (#kool-stop-answer): interrupt() ตัดเสียงทันที + ยกเลิกคำตอบที่กำลังสร้าง → กลับไปฟังต่อเลย
 *   พูดแทรกระหว่าง AI พูด (barge-in) = หยุดเอง · ไมค์เปิด echoCancellation ไว้ จึงไม่ค่อยจับเสียงของ AI เอง
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { csrfToken } from "@/lib/api";
import { attachOutput, outputState, subscribeOutput } from "@/lib/audio-output";

export type VoicePhase = "off" | "listening" | "transcribing" | "thinking" | "speaking";
type Hooks = { __voiceAutoStopMs?: number };
export type VoiceAsk = (q: string, signal: AbortSignal) => Promise<string | null>;

const SPEECH_LANG: Record<string, string> = { th: "th-TH", en: "en-US", "zh-Hans": "zh-CN", ko: "ko-KR", lo: "lo-LA", vi: "vi-VN" };
const SILENCE_MS = 1100;
const MAX_MS = 15_000;
const START_RMS = 0.035;
// พูดแทรก: ดังกว่าตอนเริ่มฟังมาก + ต่อเนื่อง ≥ 300ms (กันเสียงสะท้อน/เสียงรบกวนสั้น ๆ)
const BARGE_RMS = 0.1;
const BARGE_MS = 300;

function pickMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export function useVoiceChat(opts: { lang: string; ask: VoiceAsk; onError: (code: string) => void }) {
  const [phase, setPhase] = useState<VoicePhase>("off");
  const [level, setLevel] = useState(0);
  const [engine, setEngine] = useState<"workers-ai" | "browser" | "none" | null>(null);
  const on = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const raf = useRef(0);
  const detachOut = useRef<(() => void) | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const optsRef = useRef(opts);
  const turn = useRef<AbortController | null>(null);
  const speakDone = useRef<(() => void) | null>(null);
  // ปุ่มลำโพงเปลี่ยนอุปกรณ์กลางคำพูด → AudioContext ตามด้วย
  useEffect(() => subscribeOutput(() => ctxRef.current && sinkCtx(ctxRef.current)), []);
  useEffect(() => () => detachOut.current?.(), []);
  optsRef.current = opts;

  const cleanup = useCallback(() => {
    on.current = false;
    turn.current?.abort();
    speakDone.current?.();
    cancelAnimationFrame(raf.current);
    try {
      if (rec.current?.state === "recording") rec.current.stop();
    } catch {
      // หยุดแล้ว
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    audioEl.current?.pause();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    void ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    setLevel(0);
    setPhase("off");
  }, []);
  useEffect(() => cleanup, [cleanup]);

  /** ฟัง 1 รอบ → คืน blob + ความยาว (null = ไม่มีเสียงพูด/หยุดแล้ว) */
  const listenOnce = useCallback(async (): Promise<{ blob: Blob; ms: number } | null> => {
    const s = stream.current!;
    const ac = ctxRef.current!;
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(s).connect(an);
    const buf = new Float32Array(an.fftSize);
    const mime = pickMime();
    const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
    rec.current = r;
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const started = performance.now();
    let spoke = 0;
    let quietSince = 0;
    setPhase("listening");
    return new Promise((resolve) => {
      r.onstop = () => {
        cancelAnimationFrame(raf.current);
        setLevel(0);
        const ms = performance.now() - started;
        resolve(on.current && chunks.length && spoke ? { blob: new Blob(chunks, { type: r.mimeType || "audio/webm" }), ms } : null);
      };
      r.start(250);
      const auto = (window as Hooks).__voiceAutoStopMs; // E2E: ไมค์จำลองเสียงต่อเนื่อง → หยุดตามเวลา
      const tick = () => {
        if (!on.current) return r.state === "recording" && r.stop();
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        setLevel(Math.min(1, rms * 8));
        const now = performance.now();
        if (rms > START_RMS) {
          spoke = spoke || now;
          quietSince = 0;
        } else if (spoke && !quietSince) quietSince = now;
        const done = auto ? now - started > auto : (spoke && quietSince && now - quietSince > SILENCE_MS) || now - started > MAX_MS;
        if (auto && rms > 0) spoke = spoke || now;
        if (done) return r.state === "recording" && r.stop();
        if (!spoke && now - started > MAX_MS) return r.state === "recording" && r.stop();
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    });
  }, []);

  /** พูดตอบ: ไฟล์จากเซิร์ฟเวอร์ หรือเสียงของเบราว์เซอร์ · ตาขยับตามเสียงจริง */
  const speak = useCallback(async (text: string, signal: AbortSignal) => {
    const { lang } = optsRef.current;
    setPhase("speaking");
    const res = await fetch("/chat/api/support/voice/tts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text, lang }), signal }).catch(() => null);
    if (signal.aborted) return;
    if (res?.status === 200) {
      setEngine("workers-ai");
      const blob = await res.blob().catch(() => null);
      if (!blob || signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      audioEl.current = a;
      detachOut.current?.();
      detachOut.current = attachOutput(a); // ตามปุ่มลำโพง (#esport-call-speaker)
      const ac = ctxRef.current;
      let an: AnalyserNode | null = null;
      if (ac) {
        try {
          an = ac.createAnalyser();
          an.fftSize = 512;
          const src = ac.createMediaElementSource(a);
          src.connect(an);
          an.connect(ac.destination);
          sinkCtx(ac); // เสียงผ่าน AudioContext → ตั้งเสียงออกที่ context ด้วย (Chrome 110+)
        } catch {
          an = null;
        }
      }
      const buf = new Uint8Array(512);
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (an) {
            an.getByteTimeDomainData(buf);
            let peak = 0;
            for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
            setLevel(Math.min(1, peak / 48));
          }
          if (!a.paused && on.current) raf.current = requestAnimationFrame(tick);
        };
        a.onplay = () => (raf.current = requestAnimationFrame(tick));
        a.onended = a.onerror = () => resolve();
        speakDone.current = () => {
          a.pause();
          resolve();
        };
        void a.play().catch(() => resolve());
      });
      speakDone.current = null;
      URL.revokeObjectURL(url);
      setLevel(0);
      return;
    }
    // เบราว์เซอร์พูดเอง (ฟรี ในเครื่อง) — ไม่มีเสียงภาษานั้น = ตอบเป็นข้อความอย่างเดียว
    const synth = typeof speechSynthesis !== "undefined" ? speechSynthesis : null;
    const code = SPEECH_LANG[lang] ?? "en-US";
    const voice = synth?.getVoices().find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(code.slice(0, 2).toLowerCase()));
    if (!synth || (!voice && synth.getVoices().length > 0)) {
      setEngine("none");
      return;
    }
    setEngine("browser");
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = code;
      try {
        if (voice) u.voice = voice;
      } catch {
        // เบราว์เซอร์ไม่ยอมรับ voice นี้ = ใช้ค่าเริ่มของภาษา
      }
      let decay: ReturnType<typeof setInterval> | undefined;
      u.onboundary = () => setLevel(0.9);
      u.onstart = () => {
        decay = setInterval(() => setLevel((l) => Math.max(0.15, l * 0.6)), 90);
      };
      u.onend = u.onerror = () => {
        clearInterval(decay);
        setLevel(0);
        resolve();
      };
      speakDone.current = () => {
        clearInterval(decay);
        synth.cancel();
        resolve();
      };
      synth.speak(u);
    });
    speakDone.current = null;
  }, []);

  /** กด "หยุดตอบ": เสียงหยุดทันที (pause/cancel ในเครื่อง ไม่รอเน็ต) · ยกเลิกคำขอ AI/เสียง · ป้าย "กำลังฟัง..." ทันที */
  const interrupt = useCallback(() => {
    if (!on.current || !turn.current) return;
    turn.current.abort();
    speakDone.current?.();
    speakDone.current = null;
    audioEl.current?.pause();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    cancelAnimationFrame(raf.current);
    setLevel(0);
    setPhase("listening");
  }, []);

  /** ฟังไมค์ระหว่าง AI พูด: พูดแทรกดัง ๆ ต่อเนื่อง = หยุดตอบเอง · คืนฟังก์ชันเลิกฟัง */
  const watchBargeIn = useCallback(() => {
    const s = stream.current;
    const ac = ctxRef.current;
    if (!s || !ac || (window as Hooks).__voiceAutoStopMs) return () => {}; // E2E ไมค์จำลองดังต่อเนื่อง = ไม่ใช้
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    const src = ac.createMediaStreamSource(s);
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    let loud = 0;
    const iv = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const now = performance.now();
      if (Math.sqrt(sum / buf.length) > BARGE_RMS) {
        loud = loud || now;
        if (now - loud >= BARGE_MS) interrupt();
      } else loud = 0;
    }, 50);
    return () => {
      clearInterval(iv);
      src.disconnect();
    };
  }, [interrupt]);

  const loop = useCallback(async () => {
    while (on.current) {
      const got = await listenOnce();
      if (!on.current) break;
      if (!got) continue;
      setPhase("transcribing");
      const res = await fetch(`/chat/api/support/voice/transcribe?dur=${Math.round(got.ms)}&lang=${encodeURIComponent(optsRef.current.lang)}`, { method: "POST", headers: { "Content-Type": got.blob.type, "x-csrf-token": csrfToken() }, body: got.blob }).catch(() => null);
      if (!res?.ok) {
        const code = ((await res?.json().catch(() => ({}))) as { error?: string })?.error ?? "voice_failed";
        optsRef.current.onError(code);
        cleanup();
        return;
      }
      const { text } = (await res.json()) as { text: string };
      if (!on.current) break;
      if (!text.trim()) continue;
      setPhase("thinking");
      const t = new AbortController();
      turn.current = t;
      const answer = await optsRef.current.ask(text, t.signal).catch(() => null);
      if (!on.current) break;
      if (answer && !t.signal.aborted) {
        const unwatch = watchBargeIn();
        await speak(answer, t.signal);
        unwatch();
      }
      turn.current = null; // ถูกหยุด = วนกลับไปฟังทันที (ไม่อ่านต่อ)
    }
  }, [cleanup, listenOnce, speak, watchBargeIn]);

  const start = useCallback(async () => {
    if (on.current) return;
    try {
      // ขอสิทธิ์ไมค์ตอนผู้ใช้กดปุ่มเท่านั้น
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch {
      optsRef.current.onError("mic_denied");
      return;
    }
    ctxRef.current = new AudioContext();
    on.current = true;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.getVoices(); // โหลดรายชื่อเสียงไว้ก่อน
    void loop();
  }, [loop]);

  return { phase, level, engine, start, stop: cleanup, interrupt, active: phase !== "off" };
}

/** AudioContext.setSinkId (Chrome/Edge 110+) · เบราว์เซอร์อื่นไม่มี = ออกตามเครื่อง */
function sinkCtx(ac: AudioContext) {
  const a = ac as AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
  const id = outputState().deviceId;
  if (typeof a.setSinkId === "function" && a.sinkId !== id) void a.setSinkId(id).catch(() => {});
}
