"use client";
/**
 * โหมดคุยด้วยเสียงกับแอดมิน AI (#esport-ai-voice): กดครั้งเดียว → ฟัง → ถอดเสียง → ส่ง AI → พูดตอบ → ฟังต่อ · กดหยุดได้ทุกเมื่อ
 * - ขอสิทธิ์ไมค์หลังผู้ใช้กดเท่านั้น · ตัดช่วงพูดด้วยระดับเสียง (เงียบ ~1.1 วิหลังพูด = จบ · ยาวสุด 15 วิ)
 * - เสียงตอบ: เซิร์ฟเวอร์คืนไฟล์ (Workers AI MeloTTS · en/zh/ko) หรือ 204 = speechSynthesis ของเบราว์เซอร์ (ไทย/ลาว · โควตาใกล้เต็ม)
 * - ตา talk ขยับตามระดับเสียงที่เล่นจริง (ไฟล์ = AnalyserNode · เบราว์เซอร์พูด = จังหวะคำ onboundary)
 * - ไฟล์เสียงไม่เก็บ: ส่งไปถอดแล้วทิ้ง
 * - #voice-ai-transcript-preview (Kelvin 22:33 10 ธ.ค.): ถอดเสียงได้แล้วโชว์คำที่ได้ยินสั้น ๆ (HEARD_MS) ก่อนส่ง AI
 *   ปุ่ม "พูดใหม่" = ทิ้งแล้วฟังใหม่ (ไม่ส่ง AI) · แตะคำ = ส่งเลย · คำยังโชว์ระหว่าง AI คิด/ตอบ จนเริ่มฟังรอบใหม่
 */
import { callBusy } from "@/lib/call-line";
import { useCallback, useEffect, useRef, useState } from "react";
import { csrfToken } from "@/lib/api";
import { attachOutput, outputState, subscribeOutput } from "@/lib/audio-output";
import { cartoonFile, readVoiceStyle, speakDevice } from "@/lib/ixzy-speak";
import { isSerious } from "@/lib/ixzy-voice";
import { clipUrl } from "@/lib/voice-clips";
import { BargeDetector, EchoCalibrator, firstSentences, isReadMore, pickFiller, pttVerdict, speakable, speechChunks } from "@/lib/say";
import type { AskVoice } from "./media";
import { trimLead } from "./trim";

export type VoicePhase = "off" | "listening" | "transcribing" | "heard" | "thinking" | "speaking" | "ptt";
type Hooks = { /** E2E: คลิปที่ถือว่ามีไฟล์ (#ixzy-voice) */ __voiceClips?: string[]; __voiceAutoStopMs?: number; __voiceHeardMs?: number; /** E2E: false = ปิดการฟังแทรก (ไมค์จำลองมีเสียงตลอด) */ __voiceBarge?: boolean; /** E2E: จำลองผู้ใช้พูดแทรกหลังเริ่มฟังแทรกกี่ ms */ __voiceBargeAt?: number };
/** ฟังแทรกรอบละกี่ ms ก่อนเริ่มอัดใหม่ (ไม่ให้คลิปมีเสียง AI หลุดนำหน้ายาว) */
const BARGE_CYCLE_MS = 3000;
/** เวลาโชว์คำที่ได้ยินก่อนส่ง AI (กด "พูดใหม่" ได้ในช่วงนี้) */
export const HEARD_MS = 1500;

const SILENCE_MS = 1100;
const MAX_MS = 15_000;
const START_RMS = 0.035;

function pickMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export function useVoiceChat(opts: { lang: string; speakMode?: "short" | "full"; /** #kool-voice-short J: ptt = กดค้างแล้วพูด (ไม่ฟังเอง ไม่ฟังแทรกจากเสียง) */ inputMode?: "auto" | "ptt"; /** #kool-voice-short I: ประโยคคั่นตอนค้นเว็บ (2–3 แบบ) */ fillers?: string[]; ask: (q: string, voice: AskVoice) => Promise<string | null>; onError: (code: string) => void }) {
  const [phase, setPhase] = useState<VoicePhase>("off");
  const [level, setLevel] = useState(0);
  const [engine, setEngine] = useState<"workers-ai" | "browser" | "none" | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  /** คำตอบเต็มล่าสุด (การ์ดคำตอบเต็ม · อ่านต่อ) */
  const [full, setFull] = useState<string>("");
  const fullRef = useRef("");
  const stopped = useRef(false); // ตัดเสียง/คำตอบของรอบนี้แล้ว (แทรก/ปุ่มหยุด)
  const pendingFull = useRef(false); // ผู้ใช้ขออ่านเต็ม
  const cancelSpeak = useRef<(() => void) | null>(null);
  const aiSpeaking = useRef(false);
  const turnAbort = useRef<AbortController | null>(null);
  const bargeStop = useRef<(() => void) | null>(null);
  // J: กดค้างแล้วพูด
  type Clip = { blob: Blob; ms: number; /** พูดแทรก: ms (นับจากเริ่มอัด) ที่ตรวจพบว่าเริ่มพูด */ lead?: number };
  const pttWait = useRef<((c: Clip | null) => void) | null>(null);
  const pttPending = useRef<Clip | null>(null);
  const pttRec = useRef<{ r: MediaRecorder; chunks: Blob[]; t0: number; raf: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState<"short" | null>(null);
  /** ช่วงโชว์คำที่ได้ยิน: ผู้ใช้ตัดสิน (ส่งเลย/พูดใหม่) หรือครบเวลา = ส่ง */
  const decide = useRef<((d: "send" | "retry") => void) | null>(null);
  const on = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const raf = useRef(0);
  const detachOut = useRef<(() => void) | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const optsRef = useRef(opts);
  const phaseRef = useRef<VoicePhase>("off");
  phaseRef.current = phase;
  /** I: ประโยคคั่นที่พูดไปในคำถามล่าสุด (พูดครั้งเดียวต่อคำถาม) */
  const [filler, setFiller] = useState<string | null>(null);
  /** #kool-voice-short2 2: ข้อความที่กำลังพูด (คำบรรยายสด · ใช้ข้อความเดิม ไม่เรียก AI เพิ่ม) */
  const [caption, setCaption] = useState<string | null>(null);
  /** #kool-voice-short2 3: สอบเทียบเสียงสะท้อนของเครื่องนี้ (ในเครื่องเท่านั้น ไม่เก็บเสียง) */
  const cal = useRef(new EchoCalibrator());
  const [echo, setEcho] = useState<"pending" | "default" | "raised" | "off">("pending");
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
    setHeard(null);
    decide.current?.("retry");
    decide.current = null;
    turnAbort.current?.abort();
    bargeStop.current?.();
    cancelSpeak.current?.();
    pendingFull.current = false;
    stopped.current = false;
    aiSpeaking.current = false;
    if (pttRec.current) {
      cancelAnimationFrame(pttRec.current.raf);
      try {
        pttRec.current.r.stop();
      } catch {
        // หยุดแล้ว
      }
      pttRec.current = null;
    }
    pttPending.current = null;
    cal.current.reset();
    setEcho("pending");
    setCaption(null);
    pttWait.current?.(null);
    pttWait.current = null;
    setHolding(false);
    setHint(null);
    setPhase("off");
  }, []);
  useEffect(() => cleanup, [cleanup]);

  /** ฟัง 1 รอบ → คืน blob + ความยาว (null = ไม่มีเสียงพูด/หยุดแล้ว) */
  const listenOnce = useCallback(async (barge?: { onTrigger: () => void; cancelled: () => boolean }): Promise<Clip | "cycle" | null> => {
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
    const det = new BargeDetector();
    let cycled = false;
    let lead: number | undefined;
    if (!barge) {
      setHeard(null);
      setPhase("listening");
    }
    return new Promise((resolve) => {
      r.onstop = () => {
        if (!barge) cancelAnimationFrame(raf.current);
        if (!barge) setLevel(0);
        const ms = performance.now() - started;
        if (cycled) return resolve("cycle");
        resolve(on.current && chunks.length && spoke ? { blob: new Blob(chunks, { type: r.mimeType || "audio/webm" }), ms, lead } : null);
      };
      r.start(250);
      const auto = (window as Hooks).__voiceAutoStopMs; // E2E: ไมค์จำลองเสียงต่อเนื่อง → หยุดตามเวลา
      let bargeRaf = 0;
      const tick = () => {
        if (!on.current) return r.state === "recording" && r.stop();
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        const now = performance.now();
        if (barge) {
          // ฟังแทรกระหว่าง AI คิด/พูด: ต้องดังต่อเนื่อง ≥ ~400 ms (เกณฑ์สูงกว่าตอน AI พูด) จึงนับเป็นแทรก
          if (!spoke) {
            if (barge.cancelled()) return r.state === "recording" && r.stop();
            // #kool-voice-short2 3: ช่วง ~2 วิแรกที่ AI พูด = วัดเสียงลำโพงที่หลุดเข้าไมค์ (ไม่ตัดสินแทรกช่วงนี้) → ตั้งเกณฑ์ตอน AI พูดของเครื่องนี้
            const speaking = aiSpeaking.current;
            const c = cal.current;
            if (speaking && c.state === "pending") {
              c.feed(rms, now);
              if (c.state !== "pending") setEcho(c.state);
            } else if (!speaking) c.gap();
            const calibrating = speaking && c.state === "pending";
            const voiceOff = speaking && c.state === "off"; // สะท้อนแรงเกินแยกเสียงผู้ใช้ไม่ได้ = ไม่แทรกด้วยเสียงตอน AI พูด (เหลือปุ่มหยุด/กดค้างแล้วพูด)
            if ((!calibrating && !voiceOff && det.feed(rms, now, speaking, c.speaking)) || ((window as Hooks).__voiceBargeAt !== undefined && now - started >= (window as Hooks).__voiceBargeAt!)) {
              spoke = now;
              lead = now - started;
              barge.onTrigger();
            } else if (now - started > BARGE_CYCLE_MS) {
              cycled = true;
              return r.state === "recording" && r.stop();
            }
            bargeRaf = requestAnimationFrame(tick);
            return;
          }
          // แทรกแล้ว: อัดต่อจนเงียบ แล้วส่งเป็นคำถามถัดไป
          setLevel(Math.min(1, rms * 8));
          if (rms > START_RMS) quietSince = 0;
          else if (!quietSince) quietSince = now;
          if ((quietSince && now - quietSince > SILENCE_MS) || now - started > MAX_MS) return r.state === "recording" && r.stop();
          bargeRaf = requestAnimationFrame(tick);
          return;
        }
        void bargeRaf;
        setLevel(Math.min(1, rms * 8));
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

  /** ฟังแทรกทั้งรอบ AI (วนอัดใหม่ทุก ~3 วิถ้ายังไม่มีใครพูด) → คืนคลิปที่ผู้ใช้พูดแทรก (null = ไม่มี/ยกเลิก) */
  const bargeListen = useCallback(
    async (onTrigger: () => void, cancelled: () => boolean) => {
      for (;;) {
        if (!on.current || cancelled()) return null;
        const got = await listenOnce({ onTrigger, cancelled });
        if (got !== "cycle") return got;
      }
    },
    [listenOnce],
  );

  /** พูดตอบ: ไฟล์จากเซิร์ฟเวอร์ หรือเสียงของเบราว์เซอร์ · ตาขยับตามเสียงจริง */
  const speak = useCallback(async (text: string) => {
    if (stopped.current) return; // ถูกแทรก/กดหยุดแล้ว = ไม่พูดต่อ
    const { lang } = optsRef.current;
    setPhase("speaking");
    setCaption(text);
    aiSpeaking.current = true;
    try {
      await speakInner(text, lang);
    } finally {
      aiSpeaking.current = false;
      cancelSpeak.current = null;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** #ixzy-voice: เสียงของประโยคนี้ — เรื่องจริงจัง (ขอโทษ ความปลอดภัย แอดมิน กฎหมาย บัญชี เงิน) = เสียงปกติเสมอ */
  const emotionRef = useRef<string | null>(null);
  const styleOf = (text: string) => (isSerious(text, emotionRef.current) ? "normal" : readVoiceStyle());
  /** เล่นไฟล์เสียง (MeloTTS หรือคลิปสำเร็จรูป) · ปากขยับตามเสียงจริง · false = เล่นไม่ได้ (ไม่ใช่ถูกตัด) */
  const playFile = useCallback(async (url: string, cartoon: boolean): Promise<boolean> => {
    const a = new Audio(url);
    if (cartoon) cartoonFile(a);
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
    const ok = await new Promise<boolean>((resolve) => {
      cancelSpeak.current = () => (a.pause(), resolve(true));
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
      a.onended = () => resolve(true);
      a.onerror = () => resolve(false);
      void a.play().catch(() => resolve(false));
    });
    setLevel(0);
    return ok;
  }, []);
  /** คลิปสำเร็จรูปของประโยคนี้ (ไทย · เสียงการ์ตูน) → true = พูดแล้ว/ถูกตัด */
  const playClip = useCallback(
    async (text: string, lang: string) => {
      const url = styleOf(text) === "cartoon" ? clipUrl(text, lang, (window as unknown as Hooks).__voiceClips) : null;
      return url ? (await playFile(url, false)) || stopped.current || !on.current : false;
    },
    [playFile],
  );
  const speakInner = useCallback(async (text: string, lang: string) => {
    if (await playClip(text, lang)) return;
    const res = await fetch("/chat/api/support/voice/tts", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ text, lang }) }).catch(() => null);
    if (stopped.current) return;
    const style = styleOf(text);
    if (res?.status === 200) {
      setEngine("workers-ai");
      const url = URL.createObjectURL(await res.blob());
      if (!stopped.current && on.current) await playFile(url, style === "cartoon");
      URL.revokeObjectURL(url);
      return;
    }
    // เบราว์เซอร์พูดเอง (ฟรี ในเครื่อง) — ไม่มีเสียงภาษานั้น = ตอบเป็นข้อความอย่างเดียว
    const s = speakDevice(text, lang, style, setLevel);
    if (!s) return setEngine("none");
    setEngine("browser");
    cancelSpeak.current = s.cancel;
    await s.done;
  }, [playClip, playFile]);

  /** หยุดเสียง + ตัดสตรีมของรอบนี้ทันที (ปุ่มหยุด / พูดแทรก) */
  const cutTurn = useCallback(() => {
    stopped.current = true;
    cancelSpeak.current?.();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    audioEl.current?.pause();
    turnAbort.current?.abort();
  }, []);

  /** #kool-voice-short I: ประโยคคั่นตอนค้นเว็บ — เสียงเบราว์เซอร์ทุกภาษา (ไม่เรียก MeloTTS = ไม่กินโควตา) · ตัดกลางได้ (พูดแทรก/กดหยุด) */
  const speakFiller = useCallback(async (text: string) => {
    if (stopped.current || !on.current) return;
    const { lang } = optsRef.current;
    const show = () => {
      setFiller(text);
      setCaption(text);
      setPhase("speaking");
      aiSpeaking.current = true;
    };
    const clip = clipUrl(text, lang, (window as unknown as Hooks).__voiceClips);
    if (clip) show();
    if (!clip || !(await playClip(text, lang))) {
      const s = speakDevice(text, lang, styleOf(text), setLevel);
      if (s) {
        show();
        cancelSpeak.current = s.cancel;
        await s.done;
      } else if (!clip) return; // ไม่มีเสียงภาษานี้ = เงียบ (ไม่แปลงเป็นภาษาอื่น)
    }
    aiSpeaking.current = false;
    cancelSpeak.current = null;
    if (on.current && !stopped.current) setPhase("thinking");
  }, [playClip]);

  /** #kool-voice-short J: กดค้าง = หยุด AI ทันที (เหมือนพูดแทรก) + เริ่มอัด */
  const releaseRef = useRef<(cancel: boolean) => void>(() => {});
  const pttPress = useCallback(() => {
    if (!on.current || pttRec.current || !stream.current || phaseRef.current === "transcribing") return;
    decide.current?.("retry"); // กำลังโชว์คำที่ได้ยิน = ทิ้ง แล้วอัดใหม่
    cutTurn();
    const ac = ctxRef.current!;
    const an = ac.createAnalyser();
    an.fftSize = 1024;
    ac.createMediaStreamSource(stream.current).connect(an);
    const buf = new Float32Array(an.fftSize);
    const mime = pickMime();
    const r = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const h = { r, chunks, t0: performance.now(), raf: 0 };
    pttRec.current = h;
    const tick = () => {
      if (pttRec.current !== h) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 8));
      if (performance.now() - h.t0 > MAX_MS) return releaseRef.current(false); // อัดค้างนานสุด 15 วิ
      h.raf = requestAnimationFrame(tick);
    };
    h.raf = requestAnimationFrame(tick);
    r.start(250);
    setHeard(null);
    setHint(null);
    setHolding(true);
    setPhase("listening");
  }, [cutTurn]);
  const pttRelease = useCallback((cancel: boolean) => {
    const h = pttRec.current;
    if (!h) return;
    pttRec.current = null;
    cancelAnimationFrame(h.raf);
    const ms = performance.now() - h.t0;
    const v = pttVerdict(ms, cancel);
    setHolding(false);
    setLevel(0);
    h.r.onstop = () => {
      if (v === "send" && on.current && h.chunks.length) {
        const clip = { blob: new Blob(h.chunks, { type: h.r.mimeType || "audio/webm" }), ms };
        const w = pttWait.current;
        pttWait.current = null;
        if (w) w(clip);
        else pttPending.current = clip; // AI ยังกำลังถูกตัดอยู่ → รอบถัดไปหยิบไปถอดเสียง
        return;
      }
      if (v === "short") {
        setHint("short");
        setTimeout(() => setHint(null), 2500);
      }
      if (on.current && pttWait.current) setPhase("ptt");
    };
    try {
      h.r.stop();
    } catch {
      // หยุดแล้ว
    }
  }, []);
  releaseRef.current = pttRelease;

  /** พูดคำตอบเต็มผ่าน speakable() (ไม่อ่านลิงก์) ทีละท่อน — ตัดกลางทางได้ */
  const speakFull = useCallback(
    async (text: string) => {
      for (const part of speechChunks(speakable(text))) {
        if (stopped.current || !on.current) return;
        await speak(part);
      }
    },
    [speak],
  );
  const loop = useCallback(async () => {
    let carry: Clip | null = null; // คลิปที่ผู้ใช้พูดแทรกไว้ (ถอดเสียงต่อได้เลย)
    while (on.current) {
      // ขออ่านเต็ม (ปุ่ม "อ่านเต็ม" ตอนฟัง) → พูดชุดเต็มก่อนฟังต่อ
      if (pendingFull.current) {
        pendingFull.current = false;
        stopped.current = false;
        if (fullRef.current) await speakFull(fullRef.current);
        continue;
      }
      let got: Clip | null;
      if (carry) {
        // #kool-voice-short2 1: คลิปพูดแทรกเริ่มอัดตั้งแต่ AI ยังพูด → ตัดส่วนนำหน้า (เสียงสะท้อน/เงียบ) ก่อนถอดเสียง · ตัดไม่ได้ = ใช้คลิปเดิม
        got = carry;
        carry = null;
        if (got.lead !== undefined && ctxRef.current) {
          const t = await trimLead(ctxRef.current, got.blob, got.lead);
          if (t) got = { blob: t.blob, ms: t.ms };
        }
      } else if (optsRef.current.inputMode === "ptt") {
        // J: ไม่ฟังเอง — รอผู้ใช้กดค้างแล้วปล่อย (คลิปที่ปล่อยระหว่าง AI ยังถูกตัดอยู่ถูกเก็บไว้ใน pttPending)
        if (pttPending.current) {
          got = pttPending.current;
          pttPending.current = null;
        } else {
          if (!pttRec.current) setPhase("ptt");
          got = await new Promise<Clip | null>((resolve) => (pttWait.current = resolve));
          pttWait.current = null;
        }
      } else {
        const l = await listenOnce();
        got = l === "cycle" ? null : l;
      }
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
      setHeard(text);
      // #kool-voice-short D: "ขอรายละเอียด/อ่านต่อ" = พูดคำตอบเต็มที่มีอยู่ เดี๋ยวนั้น (จับในเครื่อง · ไม่ส่ง AI · ไม่เสียโควตา)
      if (fullRef.current && isReadMore(text)) {
        stopped.current = false;
        await speakFull(fullRef.current);
        continue;
      }
      setPhase("heard");
      const ms = (window as unknown as Hooks).__voiceHeardMs ?? HEARD_MS;
      const d = await new Promise<"send" | "retry">((resolve) => {
        const t = setTimeout(() => resolve("send"), ms);
        decide.current = (x) => (clearTimeout(t), resolve(x));
      });
      decide.current = null;
      if (!on.current) break;
      if (d === "retry") continue; // ทิ้งคำนี้ ไม่ส่ง AI → ฟังใหม่
      setPhase("thinking");
      stopped.current = false;
      const ac = new AbortController();
      turnAbort.current = ac;
      let turnDone = false;
      let barged = false;
      // F: ระหว่าง AI คิด/พูด เปิดไมค์ฟังต่อ → ผู้ใช้พูด = หยุดเสียง + ตัดสตรีมทันที แล้วถอดคำใหม่ตามรอบปกติ
      const bargeOn = (window as unknown as Hooks).__voiceBarge !== false && optsRef.current.inputMode !== "ptt" && echoCancelled(stream.current);
      const bargeP = bargeOn
        ? bargeListen(
            () => {
              barged = true;
              cutTurn();
              setPhase("listening");
            },
            () => turnDone,
          )
        : null;
      bargeStop.current = () => (turnDone = true);
      const full = optsRef.current.speakMode === "full";
      // #kool-voice-short: AI ส่งใจความสั้น (<say>) มาก่อนคำตอบเต็ม → เริ่มพูดทันทีที่ได้ (ไม่รอคำตอบจบ) · แชทแสดงคำตอบเต็มต่อไปเรื่อย ๆ
      let said: Promise<void> | null = null;
      let cutoff: string | null = null; // คำตอบชนเพดาน token แล้วถูกตัด → พูดบอกว่ายังมีต่อ
      let fill: Promise<void> | null = null; // I: ประโยคคั่นตอนค้นเว็บ (ครั้งเดียวต่อคำถาม)
      setFiller(null);
      emotionRef.current = null;
      fullRef.current = "";
      setFull("");
      const answer = await optsRef.current.ask(text, {
        signal: ac.signal,
        onEmotion: (e) => (emotionRef.current = e),
        onFull: (f) => {
          fullRef.current = f;
          setFull(f);
        },
        onCutoff: (note) => {
          cutoff = note;
        },
        onSearching: () => {
          const list = optsRef.current.fillers;
          if (!fill && list?.length && on.current && !stopped.current) fill = speakFiller(pickFiller(list, Math.random()));
        },
        onSay: (say) => {
          // <say> มาระหว่างพูดประโยคคั่น = พูดต่อท้าย ไม่ตัดกลาง
          if (!said && on.current && !full && !stopped.current) said = (async () => (fill && (await fill), speak(say)))();
        },
      });
      if (answer && !barged) {
        fullRef.current = answer;
        setFull(answer);
      }
      if (on.current && !stopped.current) {
        if (fill) await fill;
        if (said) await said;
        // โหมดพูดเต็ม (H) = ชุดเต็มทุกคำตอบ · ไม่มี <say> (คำตอบจากคลัง/สำเร็จรูป/AI ลืมใส่) = 2 ประโยคแรกที่ตัดลิงก์แล้ว
        else if (answer) {
          if (full) await speakFull(answer);
          else {
            const short = firstSentences(speakable(answer));
            if (short) await speak(short);
          }
        }
      } else if (said) await said;
      if (cutoff && on.current && !stopped.current) await speak(cutoff);
      // ขออ่านเต็มระหว่างพูด (ปุ่ม) → พูดชุดเต็มต่อเลย
      if (pendingFull.current && on.current && !barged) {
        pendingFull.current = false;
        stopped.current = false;
        if (fullRef.current) await speakFull(fullRef.current);
      }
      turnDone = true;
      const clip = bargeP ? await bargeP : null;
      turnAbort.current = null;
      if (barged && clip && on.current) carry = clip; // คำที่พูดแทรก → ถอดเสียงเป็นคำถามถัดไป
    }
  }, [bargeListen, cleanup, cutTurn, listenOnce, speak, speakFiller, speakFull]);

  const start = useCallback(async () => {
    if (on.current) return;
    if (callBusy()) return optsRef.current.onError("in_call");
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

  // คำบรรยายแสดงเฉพาะตอนผู้ช่วยพูด · เริ่มฟัง/ถอดเสียงรอบใหม่ = ล้าง
  useEffect(() => {
    if (phase === "listening" || phase === "transcribing" || phase === "ptt" || phase === "off") setCaption(null);
  }, [phase]);
  // J: สลับโหมดรับเสียงกลางสาย → เลิกรอบฟังเดิมแล้ววนเข้าโหมดใหม่
  const inputMode = opts.inputMode;
  useEffect(() => {
    if (!on.current) return;
    if (inputMode === "ptt") {
      if (rec.current?.state === "recording" && !turnAbort.current) rec.current.stop();
    } else pttWait.current?.(null);
  }, [inputMode]);

  /** ช่วงโชว์คำที่ได้ยิน: พูดใหม่ (ทิ้ง) / ส่งเลย */
  const retry = useCallback(() => decide.current?.("retry"), []);
  const sendNow = useCallback(() => decide.current?.("send"), []);
  /** ปุ่ม "หยุด": ตัดเสียง + สตรีมของรอบนี้ แล้วฟังต่อ (แทรกได้เสมอ แม้ไมค์จับเสียงแทรกไม่ได้) */
  const interrupt = useCallback(() => cutTurn(), [cutTurn]);
  /** ปุ่ม "อ่านเต็ม": พูดคำตอบเต็มผ่าน speakable() (ไม่อ่านลิงก์) */
  const readFull = useCallback(() => {
    if (!fullRef.current) return;
    pendingFull.current = true;
    cancelSpeak.current?.();
    if (rec.current?.state === "recording" && !turnAbort.current) rec.current.stop(); // กำลังฟังอยู่ = เลิกฟังรอบนี้
  }, []);
  return { phase, level, engine, heard, full, filler, caption, echo, holding, hint, pttPress, pttRelease, retry, sendNow, interrupt, readFull, start, stop: cleanup, active: phase !== "off" };
}

/** ไมค์ตัดเสียงสะท้อนจริงไหม — ไม่ตัด (เช่นบางเครื่อง) = ปิดการฟังแทรกอัตโนมัติ เหลือปุ่มหยุด (กัน AI ได้ยินเสียงตัวเอง) */
function echoCancelled(s: MediaStream | null): boolean {
  const t = s?.getAudioTracks()[0];
  const ec = (t?.getSettings?.() as MediaTrackSettings | undefined)?.echoCancellation;
  return ec !== false;
}

/** AudioContext.setSinkId (Chrome/Edge 110+) · เบราว์เซอร์อื่นไม่มี = ออกตามเครื่อง */
function sinkCtx(ac: AudioContext) {
  const a = ac as AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
  const st = outputState();
  const id = st.via === "sink" ? st.deviceId : "";
  if (typeof a.setSinkId === "function" && a.sinkId !== id) void a.setSinkId(id).catch(() => {});
}
