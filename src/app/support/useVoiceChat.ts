"use client";
/**
 * โหมดคุยด้วยเสียงกับแอดมิน AI (#esport-ai-voice): กดครั้งเดียว → ฟัง → ถอดเสียง → ส่ง AI → พูดตอบ → ฟังต่อ · กดหยุดได้ทุกเมื่อ
 * - ขอสิทธิ์ไมค์หลังผู้ใช้กดเท่านั้น · ตัดช่วงพูดด้วยระดับเสียง (เงียบ ~1.1 วิหลังพูด = จบ · ยาวสุด 15 วิ)
 * - ระดับเริ่มพูดปรับตามเสียงพื้นของห้อง (#esport-voice-ai-quality): วัด 300 ms แรก + ตามเสียงพื้นช้า ๆ ขณะไม่พูด
 *   เริ่มพูด = ดังกว่าพื้น ~3 เท่า ต่อเนื่อง ≥ 120 ms (กันเสียงคลิก/เคาะ) · จบ = ต่ำกว่าเกณฑ์หยุดนาน SILENCE_MS
 * - เสียงตอบ: เซิร์ฟเวอร์คืนไฟล์ (Workers AI MeloTTS · en/zh/ko) หรือ 204 = speechSynthesis ของเบราว์เซอร์ (ไทย/ลาว · โควตาใกล้เต็ม)
 * - ตา talk ขยับตามระดับเสียงที่เล่นจริง (ไฟล์ = AnalyserNode · เบราว์เซอร์พูด = จังหวะคำ onboundary)
 * - ไฟล์เสียงไม่เก็บ: ส่งไปถอดแล้วทิ้ง
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { csrfToken } from "@/lib/api";
import { attachOutput, outputState, subscribeOutput } from "@/lib/audio-output";

export type VoicePhase = "off" | "listening" | "transcribing" | "thinking" | "speaking";
type Hooks = { __voiceAutoStopMs?: number };

const SPEECH_LANG: Record<string, string> = { th: "th-TH", en: "en-US", "zh-Hans": "zh-CN", ko: "ko-KR", lo: "lo-LA", vi: "vi-VN" };
const SILENCE_MS = 1100;
const MAX_MS = 15_000;
/** เกณฑ์เริ่มพูด: พื้น × 3 + 0.008 ในช่วง [0.012, 0.08] (เดิมคงที่ 0.035 = ห้องเงียบไมค์เบาจับไม่ติด · ห้องดังตัดไม่จบ) */
export function voiceThresholds(floor: number): { start: number; stop: number } {
  const start = Math.min(0.08, Math.max(0.012, floor * 3 + 0.008));
  return { start, stop: Math.max(floor * 1.8, start * 0.6) };
}
const CALIBRATE_MS = 300;
const MIN_SPEECH_MS = 120;

function pickMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export function useVoiceChat(opts: { lang: string; ask: (q: string) => Promise<string | null>; onError: (code: string) => void }) {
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
  // ปุ่มลำโพงเปลี่ยนอุปกรณ์กลางคำพูด → AudioContext ตามด้วย
  useEffect(() => subscribeOutput(() => ctxRef.current && sinkCtx(ctxRef.current)), []);
  useEffect(() => () => detachOut.current?.(), []);
  optsRef.current = opts;

  const cleanup = useCallback(() => {
    on.current = false;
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
    let loudSince = 0;
    let quietSince = 0;
    let floor = Infinity;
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
        // เสียงพื้น: ช่วงแรก = ค่าต่ำสุด · หลังจากนั้นตามช้า ๆ เฉพาะตอนยังไม่พูด
        if (now - started < CALIBRATE_MS) floor = Math.min(floor, rms);
        else if (!spoke && rms < voiceThresholds(floor).start) floor = floor * 0.97 + rms * 0.03;
        const th = voiceThresholds(Number.isFinite(floor) ? floor : 0.01);
        if (now - started >= CALIBRATE_MS && rms > (spoke ? th.stop : th.start)) {
          loudSince = loudSince || now;
          if (!spoke && now - loudSince >= MIN_SPEECH_MS) spoke = loudSince;
          quietSince = 0;
        } else {
          loudSince = 0;
          if (spoke && !quietSince) quietSince = now;
        }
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
  const speak = useCallback(async (text: string) => {
    const { lang } = optsRef.current;
    setPhase("speaking");
    const res = await fetch("/api/support/voice/tts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text, lang }) }).catch(() => null);
    if (res?.status === 200) {
      setEngine("workers-ai");
      const url = URL.createObjectURL(await res.blob());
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
        void a.play().catch(() => resolve());
      });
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
      synth.speak(u);
    });
  }, []);

  const loop = useCallback(async () => {
    let misses = 0;
    while (on.current) {
      const got = await listenOnce();
      if (!on.current) break;
      if (!got) continue;
      setPhase("transcribing");
      const res = await fetch(`/api/support/voice/transcribe?dur=${Math.round(got.ms)}&lang=${encodeURIComponent(optsRef.current.lang)}`, { method: "POST", headers: { "Content-Type": got.blob.type, "x-csrf-token": csrfToken() }, body: got.blob }).catch(() => null);
      if (!res?.ok) {
        const code = ((await res?.json().catch(() => ({}))) as { error?: string })?.error ?? "voice_failed";
        // ชั่วคราว (เน็ต/โมเดลไม่ว่าง/ไฟล์เสีย) = แจ้งแล้วฟังต่อ · พลาดติดกัน 3 ครั้ง หรือโควตาหมด/ไมค์ = หยุด
        const transient = !res || ["stt_busy", "stt_failed", "stt_bad_audio", "voice_failed"].includes(code);
        optsRef.current.onError(transient ? "voice_failed" : code);
        if (transient && ++misses < 3) continue;
        cleanup();
        return;
      }
      misses = 0;
      const { text } = (await res.json()) as { text: string };
      if (!on.current) break;
      if (!text.trim()) continue;
      setPhase("thinking");
      const answer = await optsRef.current.ask(text);
      if (!on.current) break;
      if (answer) await speak(answer);
    }
  }, [cleanup, listenOnce, speak]);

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

  return { phase, level, engine, start, stop: cleanup, active: phase !== "off" };
}

/** AudioContext.setSinkId (Chrome/Edge 110+) · เบราว์เซอร์อื่นไม่มี = ออกตามเครื่อง */
function sinkCtx(ac: AudioContext) {
  const a = ac as AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
  const id = outputState().deviceId;
  if (typeof a.setSinkId === "function" && a.sinkId !== id) void a.setSinkId(id).catch(() => {});
}
