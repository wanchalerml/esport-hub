"use client";
/**
 * โทร 1:1 ใน DM: WebRTC P2P ตรง · signaling ผ่าน WebSocket ของห้อง DM (ไม่มี polling)
 * ICE = STUN ของ Cloudflare + TURN (credential อายุสั้น) — ICE เลือก relay เฉพาะเมื่อต่อตรงไม่ได้
 */
import { ScreenViewer } from "@/components/ScreenViewer";
import { canShareScreen } from "@/lib/install";
import { isArenaApp } from "@/lib/arena-app";
import { APP_SHARE_NAME } from "@/lib/logo";
import { markCall } from "@/lib/call-presence";
import { CallActions } from "@/components/CallActions";
import { CallMore } from "@/components/CallMore";
import { CallScene } from "@/components/CallScene";
import { callDur } from "@/lib/call-dur";
import { useCallText } from "@/lib/call-text-size";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { startRingback, startRinging, stopRinging } from "@/lib/ring";
import { Avatar } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import { ANSWER_MS, type CallSignal, type ServerMsg } from "@/realtime/protocol";
import { Icon } from "@/components/Icon";
import { PHONE_ICON, VIDEO_ICON } from "@/lib/icon-style";
import { OutputLine, SpeakerButton } from "@/components/SpeakerButton";
import { attachOutput, isIos, outputState, registerMic, startOutput } from "@/lib/audio-output";
import { micBroken, micTipStart, micTipStep, MIC_TIP_MS } from "@/lib/mic-tip";
import { micCode, outTag, readSound, soundCode } from "@/lib/call-sound";
import {
  callSummary,
  createIdleGuard,
  IDLE_AFTER_MS,
  IDLE_FPS,
  motionScore,
  TALK_LEVEL,
  AUDIO_KBPS,
  AUDIO_SAVER_KBPS,
  audioConstraints,
  createLinkMeter,
  createVideoGuard,
  dataSaverLevel,
  mbPerMin,
  preferCodecs,
  relaySavingMbMin,
  scaleFor,
  SCREEN_CAPS,
  setSaverPref,
  tuneOpus,
  tuneSender,
  videoActive,
  videoCaps,
  type Quality,
  type SaverLevel,
} from "@/lib/call-quality";
import { errorCode, reportClientError } from "@/lib/client-errors";
import { nativeCallState, onNativeHangup } from "@/lib/native-call";
import { useCallBackGuard } from "@/lib/use-call-back-guard";
import { announceIncomingCall, markInCall, pushLayer } from "@/lib/back-layers";
import { isCallError, takeWant, type CallHandle } from "@/lib/call-line";
import { useLeaveAsk, useMiniVideo } from "@/lib/use-call-mini";
import { takeIosCallNote, useWakeLock } from "@/lib/use-call-ios";
import { useCallRecord } from "@/lib/use-call-record";
import { RecAsk, RecBar } from "@/components/CallRecord";

const QUALITY_EVERY_MS = 2000;
/** E2E เท่านั้น: วัดตัวเลข "ก่อน" (ค่าเดิม) เทียบกับ "หลัง" ในเบราว์เซอร์เดียวกัน */
const qualityOff = () => !!(globalThis as { __callQualityOff?: boolean }).__callQualityOff;

const STATS_EVERY_MS = 5 * 60_000;

type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "active";
interface Props {
  u: UI;
  room: string;
  peerName: string;
  /** รูปโปรไฟล์คู่สาย (#chat-buttons-check) · ไม่มี = ตัวอักษร */
  peerAvatar?: string | null;
  /** false = socket ยังไม่เปิด (คำสั่งสำคัญเข้าคิว) */
  sendWs: (m: unknown) => boolean | void;
  bus: EventTarget;
  /** #android-share-fallback: ภาพจากคู่สาย (author = peerId) ระหว่างโทร → ขึ้นเต็มพื้นที่วิดีโอ · shotSrc = URL ภาพจาก key */
  peerId?: string;
  shotSrc?: (key: string) => string;
  onLive?: (live: boolean) => void;
  /** #call-bg-keep: กดโทร/สายเข้า → วาง = true (หน้าห้องไม่ปิด socket ตอนอยู่พื้นหลัง) */
  onBusy?: (busy: boolean) => void;
  /** #call-bg-keep-fix2: ออกจากหน้าโดยตั้งใจ (เปลี่ยนหน้า/ปิดหน้า) → หน้าห้องเรียกเพื่อเอาคำสั่งวาง (ครั้งเดียว) ส่งก่อนปิด socket */
  leaveRef?: { current: (() => unknown) | null };
  /** #call-ghost-resume: callId ที่หน้านี้ถืออยู่ (โทรออก/กำลังต่อ/คุยอยู่) · ไม่มี = null */
  holdRef?: { current: string | null };
  /** #call-stay: หน้าที่เปิดอยู่ = ห้องของสายนี้ไหม · ไปห้องของสาย · place เปลี่ยน = แถบย้ายไปหน้าอื่นแล้ว (วัดที่ลอยใหม่) */
  here: boolean;
  toRoom: () => void;
  place: number;
}

const SHOT_EXT = /\.(png|jpe?g|webp|gif|avif)$/i;

/** "5 วินาทีที่แล้ว" ตามภาษาหน้า (Intl · ไม่ hardcode) */
function agoText(at: number): string {
  const lang = typeof document !== "undefined" ? document.documentElement.lang || "th" : "th";
  const sec = Math.max(0, Math.round((Date.now() - at) / 1000));
  const f = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  return sec < 60 ? f.format(-sec, "second") : f.format(-Math.round(sec / 60), "minute");
}

/** ภาพหน้าจอล่าสุดที่คู่สายแชร์เข้ามา (เมนูแชร์ของ Android → /share) */
function useShot(bus: EventTarget, active: boolean, peerId?: string, shotSrc?: (key: string) => string) {
  const [shot, setShot] = useState<{ src: string; at: number } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active || !peerId || !shotSrc) return setShot(null);
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t !== "message" || m.message.author_id !== peerId || m.message.deleted_at) return;
      const files = new Set((m.message.files ?? []).map((f) => f.key));
      const key = m.message.attachments.filter((k) => !files.has(k) && SHOT_EXT.test(k)).pop();
      if (key) setShot({ src: shotSrc(key), at: m.message.created_at });
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  }, [bus, active, peerId, shotSrc]);
  useEffect(() => {
    if (!shot) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [shot]);
  return [shot, () => setShot(null)] as const;
}

/** ไบต์ที่รับ + ต่อผ่าน TURN หรือไม่ (จาก candidate pair ที่ใช้อยู่) */
export async function readStats(pc: RTCPeerConnection): Promise<{ received: number; sent: number; relay: boolean }> {
  const stats = await pc.getStats();
  let received = 0;
  let sent = 0;
  let relay = false;
  let pairId: string | undefined;
  stats.forEach((s) => {
    if (s.type === "transport" && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
  });
  stats.forEach((s) => {
    if (s.type === "inbound-rtp") received += s.bytesReceived ?? 0;
    if (s.type === "outbound-rtp") sent += s.bytesSent ?? 0;
    if (s.type === "candidate-pair" && (s.id === pairId || (!pairId && s.nominated && s.state === "succeeded"))) {
      const local = stats.get(s.localCandidateId);
      const remote = stats.get(s.remoteCandidateId);
      relay = local?.candidateType === "relay" || remote?.candidateType === "relay";
    }
  });
  return { received, sent, relay };
}

type Taken = { id: string; at: number; sent: boolean; queued: boolean; acked: boolean };
/** ฝั่งโทรรอสายนานเท่านี้ก่อนวางเอง (server ตัดที่ 45 วิ) */
export const RING_MS = 30_000;
/** รับสายแล้ว (accept ถึง server) แต่ WebRTC ยังไม่ติดภายในเท่านี้ = จบพร้อมบอกเหตุ (เผื่อ ICE restart 1 ครั้ง) */
const CONNECT_MS = 45_000;

export const DirectCall = forwardRef<CallHandle, Props>(function DirectCall({ u, room, peerName, peerAvatar, sendWs, bus, peerId, shotSrc, onLive, onBusy, leaveRef, holdRef, here, toRoom, place }, ref) {
  const [phase, setPhase] = useState<Phase>("idle");
  useEffect(() => {
    onBusy?.(phase !== "idle");
  }, [phase, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);
  // #call-bg-keep-fix2: กดย้อนกลับระหว่างสาย = อยู่หน้าเดิม + ข้อความสั้น
  const [backNote, setBackNote] = useState(false);
  const backNoteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // #call-minimize: ย่อจอโทรเป็นแถบใต้หัวห้อง อ่าน/พิมพ์แชทได้ระหว่างคุย · เปลี่ยนแค่การแสดงผล (element เสียง/วิดีโอและ RTCPeerConnection ตัวเดิม)
  const [mini, setMini] = useState(false);
  const canMini = phase !== "idle" && phase !== "incoming";
  const full = canMini && !mini;
  useEffect(() => {
    if (!canMini) setMini(false);
  }, [canMini]);
  const minimize = () => {
    setMore(false);
    setBackNote(false);
    setMini(true);
    setTimeout(() => miniOpen.current?.focus({ preventScroll: true }), 0);
  };
  const expand = () => {
    setBackNote(false);
    setMini(false);
    if (!here) toRoom(); // #call-stay: แตะแถบจากหน้าอื่น = กลับห้องของสายแบบจอเต็ม
    setTimeout(() => miniBtn.current?.focus({ preventScroll: true }), 0);
  };
  const root = useRef<HTMLDivElement | null>(null);
  const miniBtn = useRef<HTMLButtonElement | null>(null);
  const miniOpen = useRef<HTMLButtonElement | null>(null);
  const minimizeRef = useRef(minimize);
  minimizeRef.current = minimize;
  // ปุ่มย้อนกลับของแอป Android (__arenaBack): จอโทรเต็ม = ย่อจอ ("handled") · ย่อแล้ว = "background" เหมือนเดิม
  // layout effect: แถบย่อขึ้นจอพร้อมกับถอนชั้นนี้ (effect ธรรมดามาช้ากว่า → กดย้อนกลับ 2 ครั้งติดกัน ครั้งที่สองหาย)
  useLayoutEffect(() => (full ? pushLayer(() => (minimizeRef.current(), true)) : undefined), [full]);
  useLeaveAsk(phase !== "idle", u.callUi.leaveAsk);
  useCallBackGuard(phase !== "idle", () => {
    if (full) return minimize(); // ย้อนกลับของเบราว์เซอร์ตอนจอเต็ม = ย่อจอ
    setBackNote(true);
    clearTimeout(backNoteTimer.current);
    backNoteTimer.current = setTimeout(() => setBackNote(false), 3000);
  }, { here, full });
  useEffect(() => () => clearTimeout(backNoteTimer.current), []);
  // ออกจากหน้าโดยตั้งใจระหว่างโทรออก/คุยอยู่ = วางสายทันที (อีกฝั่งไม่ต้องรอ 30 วิ · ช่วงรอไว้ใช้กับหลุดจริงเท่านั้น)
  // สายเข้ายังไม่รับ = ไม่ปฏิเสธ (ปิดแอปตอนเรียก = ยังเรียกต่อ ตามกติกาเดิม)
  useEffect(() => {
    const id = callId.current;
    const held = phase === "idle" || phase === "incoming" || !id ? null : id;
    if (holdRef) holdRef.current = held;
    if (!leaveRef) return;
    if (!held) {
      leaveRef.current = null;
      return;
    }
    let done = false;
    leaveRef.current = () => {
      if (done) return null;
      done = true;
      return { t: "call", action: "hangup", callId: id };
    };
  }, [phase, leaveRef, holdRef]);
  useEffect(
    () => () => {
      const m = leaveRef?.current?.();
      if (m) sendWs(m);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // #call-bg-keep: คู่สาย socket หลุด (จอดับ/สลับแอป/เปลี่ยนเน็ต) = "กำลังเชื่อมต่อใหม่" ไม่ใช่สายจบ (server รอ 30 วิ)
  const [peerAway, setPeerAway] = useState(false);
  // #ios-call-sound: เพื่อนใช้ iPhone แล้วสลับแอป/จอดับ = ไมค์และเสียงฝั่งนั้นถูก iOS ตัดชั่วคราว
  const [peerBg, setPeerBg] = useState(false);
  /** กู้เสียงเองไม่ได้ → ปุ่มเดียวให้แตะ */
  const [soundStuck, setSoundStuck] = useState(false);
  // #call-record (issue #280): สวิตช์ฝั่งเซิร์ฟเวอร์มากับ /calls/ice · ปิด = ไม่มีปุ่ม
  const [recOn, setRecOn] = useState(false);
  const endRec = useRef<(() => void) | null>(null);
  // ICE restart ได้ 1 ครั้ง/สาย (WebRTC failed เช่น สลับ Wi-Fi ↔ เน็ตมือถือ) · คนโทร = คนส่ง offer ใหม่
  const offerer = useRef(false);
  const iceRestarted = useRef(false);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // #photo-viewer ข้อ 2: อยู่ในสาย = ปุ่มย้อนกลับของแอปพับไปพื้นหลัง ไม่วางสาย
  useEffect(() => (phase === "idle" ? undefined : markInCall()), [phase]);
  const [shot, closeShot] = useShot(bus, phase === "active", peerId, shotSrc);
  // หน้าแชร์ถามได้ว่ากำลังโทรห้องไหน (ภาพหน้าจอจากเมนูแชร์ → ห้องนี้ทันที)
  useEffect(() => {
    const on = phase === "active";
    onLive?.(on);
    markCall(on ? room : null);
    return () => {
      if (on) markCall(null);
    };
  }, [phase, room, onLive]);
  const [video, setVideo] = useState(false);
  const [muted, setMuted] = useState(false);
  const [statusFull, setStatusFull] = useState(false);
  // กล้อง (#esport-call-cam-share): เปิด/ปิดได้ตลอดสาย · โทรเสียงแล้วเปิดกล้อง = กลายเป็นวิดีโอทันที (renegotiate) ไม่ต้องวางสาย
  const [camOn, setCamOn] = useState(false);
  // #call-native-state: ได้ไมค์ของสายแล้ว (โทรออก/รับสาย) → บอกแอป Android ให้เปิด foreground service
  const [micLive, setMicLive] = useState(false);
  /** #call-ui: แผ่น "เพิ่มเติม" */
  const [more, setMore] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [multiCam, setMultiCam] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const camSender = useRef<RTCRtpSender | null>(null);
  const unregMic = useRef<(() => void) | null>(null);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [usedMb, setUsedMb] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const callId = useRef<string | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const reported = useRef(0);
  const remoteVideo = useRef<HTMLVideoElement | null>(null);
  const localVideo = useRef<HTMLVideoElement | null>(null);
  const statsTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  // แชร์จอ (#esport-screenshare): 720p/15fps + เสียงจากแท็บ/จอถ้าเบราว์เซอร์ให้ · มือถือส่วนใหญ่ไม่มี getDisplayMedia
  const [sharing, setSharing] = useState(false);
  /** ดูภาพอีกฝั่ง/จอที่แชร์เต็มจอ + ซูม (#screen-share-desktop-only ③) */
  const [viewing, setViewing] = useState<MediaStream | null>(null);
  const [remoteVideoOn, setRemoteVideoOn] = useState(false);
  /** อีกฝั่งปิดกล้อง (สัญญาณ cam) หรือภาพหยุดส่ง (track mute) → โชว์รูป/ชื่อแทนกรอบดำ */
  const [remoteCamOff, setRemoteCamOff] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  // #call-expand-btn: ภาพอีกฝ่ายมาถึงจริงแล้ว (มีเฟรมให้วาด) — ก่อนหน้านั้นโชว์รูปโปรไฟล์ ไม่ใช่ปุ่ม ▶ ของ WebView
  const [remoteFrame, setRemoteFrame] = useState(false);
  const seeFrame = (e: { currentTarget: HTMLVideoElement }) => setRemoteFrame(e.currentTarget.videoWidth > 0 && e.currentTarget.readyState >= 2);
  // ── #call-answer-silent (issue #277) ──
  /** เพิ่มทุกครั้งที่สายจบ: งานที่รอไมค์/เส้นทางเทียบเลขนี้ก่อนทำต่อ */
  const gen = useRef(0);
  /** สายที่เรากดรับ: sent = ส่ง accept แล้ว · queued = ส่งตอน socket หลุด · acked = server รับแล้ว */
  const taken = useRef<Taken | null>(null);
  const answerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const audioTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** คนโทร: อีกฝั่งกดรับแล้ว รอ accept */
  const [answering, setAnswering] = useState(false);
  const [redial, setRedial] = useState(false);
  const shareTracks = useRef<MediaStreamTrack[]>([]);
  const camBefore = useRef<MediaStreamTrack | null>(null);
  const uiTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** รอสาย ~30 วิ แล้ววางเอง = การ์ด "ไม่มีผู้รับสาย" (#esport-call-offline) */
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ringNote, setRingNote] = useState<string | null>(null);
  // คุณภาพสาย (#esport-call-quality): ตัวบอกสัญญาณ · ภาพปิดชั่วคราวเมื่อเน็ตแย่มาก · ประหยัดเน็ต · อีกฝั่งไม่ได้ดู = ลดภาพ
  const [quality, setQuality] = useState<Quality | null>(null);
  const [videoPaused, setVideoPaused] = useState(false);
  const qTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** โหมดประหยัดเน็ต (#call-data-saver) — ref ใช้ในตัวจัดการ · state ใช้วาดจอ */
  const saver = useRef<SaverLevel>("off");
  const [saverUi, setSaverUi] = useState<SaverLevel>("off");
  const setSaver = (l: SaverLevel) => {
    saver.current = l;
    setSaverUi(l);
  };
  const audioKbps = () => (saver.current !== "off" ? AUDIO_SAVER_KBPS : AUDIO_KBPS);
  /** แท็บ/แอปอยู่พื้นหลังหรือจอดับ = หยุดส่งภาพกล้องชั่วคราว (เสียงต่อ) */
  const hiddenNow = useRef(false);
  const startedAt = useRef(0);
  const [rateMb, setRateMb] = useState<number | null>(null);
  /** #call-data-saver-2: ภาพนิ่ง+เงียบนาน → 5fps · สรุปท้ายสาย */
  const idleRef = useRef(false);
  const [idle, setIdle] = useState(false);
  const hadVideo = useRef(false);
  const lastFrame = useRef<Uint8Array | null>(null);
  const frameCanvas = useRef<HTMLCanvasElement | null>(null);
  const [summary, setSummary] = useState<{ mb: number; saverMb: number | null; saving: boolean } | null>(null);
  /** ภาพย่อ 32×18 สีเทาจากกล้องตัวเอง (ในเครื่อง ไม่ส่งไปไหน) → ความต่างจากรอบก่อน · ไม่มีภาพ = null */
  const sampleMotion = (): number | null => {
    const forced = (window as unknown as { __motion?: number }).__motion; // E2E: กล้องปลอมขยับตลอด
    if (typeof forced === "number") return forced;
    const v = localVideo.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const c = (frameCanvas.current ??= document.createElement("canvas"));
    c.width = 32;
    c.height = 18;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(v, 0, 0, 32, 18);
    const px = g.getImageData(0, 0, 32, 18).data;
    const gray = new Uint8Array(32 * 18);
    for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
    const m = motionScore(lastFrame.current, gray);
    lastFrame.current = gray;
    return m;
  };
  const peerViewing = useRef(true);
  const lastCaps = useRef("");
  const relayOnly = useRef(false);
  const lastLink = useRef<{ relay: boolean; paused: boolean; codec: string | null }>({ relay: false, paused: false, codec: null });
  /** SDP ที่ส่งให้อีกฝั่ง: ขอ Opus FEC/DTX/บิตเรตเสียงพูด (fmtp = สิ่งที่ฝั่งเราอยากรับ) */
  const wire = (sdp: string | undefined) => (qualityOff() ? sdp ?? "" : tuneOpus(sdp ?? "", saver.current !== "off" ? AUDIO_SAVER_KBPS : AUDIO_KBPS));

  /** ปรับภาพตามเส้นทาง (P2P ≤720p · TURN 360p ง3) + ประหยัดเน็ต + อีกฝั่งดูอยู่ไหม + เน็ตแย่มาก */
  const applyVideo = useCallback(async (relayNow: boolean, paused: boolean, codec: string | null = null) => {
    const p = pc.current;
    const sender = p?.getSenders().find((x) => x.track?.kind === "video");
    if (!sender?.track) return;
    const screen = shareTracks.current.includes(sender.track);
    const caps = videoCaps({ relay: relayNow || relayOnly.current || !!(window as unknown as { __force360?: boolean }).__force360, saver: saver.current, codec }); // __force360 = E2E เทียบที่คุณภาพเท่ากัน
    const viewing = peerViewing.current;
    const hidden = hiddenNow.current;
    const still = idleRef.current && !screen;
    const key = `${screen}|${caps.height}|${caps.maxBitrate}|${caps.frameRate}|${viewing}|${paused}|${hidden}|${still}`;
    if (key === lastCaps.current) return;
    lastCaps.current = key;
    if (!screen) await sender.track.applyConstraints({ width: { ideal: caps.width }, height: { ideal: caps.height }, frameRate: { max: caps.frameRate } }).catch(() => {});
    // setParameters เท่านั้น (ไม่ renegotiate): เพดานบิต + เฟรม + ย่อภาพถ้ากล้องยังส่งใหญ่กว่าเพดาน
    const h = screen ? undefined : sender.track.getSettings?.().height;
    await tuneSender(sender, {
      screen,
      maxBitrate: !viewing ? 100_000 : screen ? SCREEN_CAPS.maxBitrate : caps.maxBitrate,
      maxFramerate: screen ? SCREEN_CAPS.frameRate : still ? Math.min(IDLE_FPS, caps.frameRate) : caps.frameRate,
      scaleDown: screen ? undefined : !viewing ? 4 : scaleFor(h, caps.height),
      active: videoActive({ paused, hidden, screen }),
    });
  }, []);

  const report = useCallback(async (send = true) => {
    if (!pc.current) return;
    const s = await readStats(pc.current).catch(() => null);
    if (!s) return;
    setRelay(s.relay);
    setUsedMb(Math.round(((s.received + s.sent) / 1e6) * 10) / 10);
    if (startedAt.current) setRateMb(mbPerMin(s.received + s.sent, Date.now() - startedAt.current));
    if (!send) return; // อัปเดตตัวเลขบนจออย่างเดียว (getStats ในเครื่อง ไม่มีคำขอ)
    const delta = s.received - reported.current;
    if (delta > 0) {
      sendWs({ t: "media_stats", kind: s.relay ? "turn" : "p2p", bytes: delta });
      reported.current = s.received;
    }
  }, [sendWs]);

  /** redial = จบก่อนต่อติด → การ์ดจบสายมีปุ่มโทรกลับ */
  const cleanup = useCallback(
    async (msg?: string, redial = false) => {
      gen.current++; // งานของสายนี้ที่ยังรออยู่ (ไมค์/เส้นทาง) ต้องเลิก ไม่เปิดไมค์ทิ้งไว้หลังสายจบ
      endRec.current?.(); // ปิดไฟล์บันทึกก่อนปิดไมค์/สาย
      taken.current = null;
      clearTimeout(answerTimer.current);
      clearTimeout(audioTimer.current);
      setAnswering(false);
      setRedial(redial);
      // สรุปท้ายสาย (getStats ในเครื่อง) — ก่อนล้างตัวนับ
      if (pc.current && startedAt.current) {
        const st = await readStats(pc.current).catch(() => null);
        const sum = st && callSummary({ bytes: st.received + st.sent, ms: Date.now() - startedAt.current, video: hadVideo.current, saving: saver.current !== "off" });
        setSummary(sum ? { ...sum, saving: saver.current !== "off" } : null);
        // #call-mb-health: ตัวเลขอย่างเดียว (ไบต์รวม · โหมด · ชนิดเน็ต · P2P/TURN) — ส่งหลัง hangup ให้ DO ตรวจกับสายที่เพิ่งจบ
        if (st && callId.current) {
          const net = (navigator as Navigator & { connection?: { type?: string } }).connection?.type;
          const id = callId.current;
          const msg = {
            t: "call_mb" as const,
            callId: id,
            bytes: st.received + st.sent,
            mode: saver.current === "off" ? ("normal" as const) : saver.current,
            net: net === "cellular" || net === "wifi" ? net : null,
            route: st.relay ? ("turn" as const) : ("p2p" as const),
            video: hadVideo.current,
          };
          setTimeout(() => sendWs(msg), 300); // หลังข้อความวางสาย (DO บันทึกสายที่จบก่อน)
        }
      }
      stopRinging();
      if (ringTimer.current) clearTimeout(ringTimer.current);
      ringTimer.current = null;
      setRingNote(null);
      if (statsTimer.current) clearInterval(statsTimer.current);
      if (uiTimer.current) clearInterval(uiTimer.current);
      if (qTimer.current) clearInterval(qTimer.current);
      qTimer.current = null;
      setQuality(null);
      setVideoPaused(false);
      startedAt.current = 0;
      setRateMb(null);
      idleRef.current = false;
      setIdle(false);
      hadVideo.current = false;
      lastFrame.current = null;
      hiddenNow.current = false;
      lastCaps.current = "";
      peerViewing.current = true;
      relayOnly.current = false;
      for (const t of shareTracks.current) t.stop();
      shareTracks.current = [];
      setSharing(false);
      setRemoteVideoOn(false);
      setRemoteFrame(false);
      setRemoteCamOff(false);
      setRemoteMuted(false);
      statsTimer.current = null;
      uiTimer.current = null;
      await report();
      pc.current?.close();
      pc.current = null;
      unregMic.current?.();
      unregMic.current = null;
      local.current?.getTracks().forEach((t) => t.stop());
      local.current = null;
      callId.current = null;
      pending.current = [];
      setPeerAway(false);
      setPeerBg(false);
      setSoundStuck(false);
      offerer.current = false;
      iceRestarted.current = false;
      if (restartTimer.current) clearTimeout(restartTimer.current);
      restartTimer.current = null;
      reported.current = 0;
      setPhase("idle");
      setCamOn(false);
      setMuted(false); // สายใหม่ = ไมค์ใหม่ เปิดเสมอ (เดิมป้าย "ไมค์ปิด" ค้างข้ามสายทั้งที่ไมค์เปิด)
      setMicLive(false);
      setHint(null);
      camSender.current = null;
      setRelay(null);
      if (msg) setNote(msg);
    },
    [report, sendWs],
  );

  /** #esport-video-pip-bug: กรอบเล็ก (ภาพตัวเอง) ต้องได้ stream ทุกครั้งที่ element mount — เดิมตั้งครั้งเดียวใน getMedia ซึ่งฝั่งโทรออกยังไม่มี element = กรอบดำ */
  const bindLocal = (el: HTMLVideoElement | null) => {
    localVideo.current = el;
    if (!el || !local.current || el.srcObject === local.current) return;
    el.srcObject = local.current;
    void el.play().catch(() => {});
  };

  const syncRec = useRef<(() => void) | null>(null);
  const swapMicTrack = async (t: MediaStreamTrack) => {
    const s = local.current;
    const old = s?.getAudioTracks()[0];
    const sender = pc.current?.getSenders().find((x) => x.track === old || (!x.track && old === undefined));
    if (sender) await sender.replaceTrack(t);
    if (s && old) s.removeTrack(old);
    s?.addTrack(t);
    syncRec.current?.();
  };
  /**
   * #ios-call-sound: กลับมาหน้าแอประหว่างสาย — ไมค์ถูกตัด (ended · iOS: muted ค้าง) = เปิดใหม่แล้ว replaceTrack · เสียงอีกฝั่งหยุด = เล่นต่อ
   * ไม่ renegotiate (เส้นทาง relay ของผู้เยาว์คงเดิม) · คงสถานะปิดไมค์ที่ผู้ใช้เลือก · กู้ไม่ได้ = ปุ่ม "แตะเพื่อเปิดเสียงต่อ"
   */
  const fixing = useRef(false);
  /** #call-no-sound: ตัวเล่นเสียงอีกฝั่งต้องเล่นอยู่จริง (ไม่พึ่ง autoplay อย่างเดียว) · false = สั่งเล่นแล้วยังหยุด */
  const playRemote = async (): Promise<boolean> => {
    for (let i = 0; i < 2; i++) {
      const v = remoteVideo.current;
      if (!v?.srcObject || !v.paused) return true;
      // play() ค้างได้เมื่อยังไม่มีเฟรมภาพ → รอแค่ครู่เดียวแล้วดูสถานะจริง
      await Promise.race([v.play().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    }
    return !remoteVideo.current?.paused;
  };
  /** ระบบหยุดเสียงกลางสาย (แอปอื่นแย่งเสียง) = เล่นต่อเอง · จำกัดครั้งกันวน */
  const pauses = useRef(0);
  const onRemotePause = () => {
    if (!callId.current || !startedAt.current || document.visibilityState === "hidden" || ++pauses.current > 5) return;
    void fixSoundRef.current();
  };
  const fixSound = async (tapped = false, force = false) => {
    const id = callId.current;
    if (!id || !pc.current || !local.current || fixing.current) return;
    if (document.visibilityState === "hidden") return void playRemote(); // ไมค์เปิดจากพื้นหลังไม่ได้ · เสียงอีกฝั่งลองเล่นได้
    fixing.current = true;
    const gone = () => callId.current !== id;
    const mic = () => local.current?.getAudioTracks()[0];
    const dead = () => {
      const t = mic();
      return !!t && (t.readyState === "ended" || (isIos() && t.muted));
    };
    let again = force; // ปุ่ม "เปิดไมค์ใหม่" = เปิดใหม่แม้เครื่องยังบอกว่าไมค์ทำงาน
    let bad = false;
    try {
      if (tapped) await playRemote(); // ในจังหวะแตะ ก่อน await อื่น
      if (!again && dead() && mic()?.readyState === "live") await new Promise((r) => setTimeout(r, 800)); // iOS คืนไมค์เองได้ภายในครู่เดียว
      if (!gone() && (again || dead())) {
        again = false;
        const old = mic();
        const dev = old?.getSettings?.().deviceId;
        const t = (await navigator.mediaDevices.getUserMedia({ audio: { ...audioConstraints(), ...(dev ? { deviceId: dev } : {}) } })).getAudioTracks()[0];
        if (gone()) t.stop();
        else {
          t.enabled = old?.enabled ?? true;
          await swapMicTrack(t);
          old?.stop();
        }
      }
      if (!gone() && !(await playRemote())) {
        bad = true;
        if (!gone()) reportClientError({ area: "call", code: `player_stopped:${outTag(outputState().kind)}` });
      }
    } catch (e) {
      bad = true;
      if (!gone() && tapped && e instanceof DOMException && e.name === "NotAllowedError") setMicDenied(true);
    } finally {
      fixing.current = false;
      if (!gone()) setSoundStuck(bad);
    }
  };
  // #mic-quiet-tip: ไมค์เราเสียเอง (ended/muted) เกิน 5 วิ = บอกบนจอเรา + ปุ่มเปิดไมค์ใหม่ (ทางเดียวกับ fixSound ไม่ต่อสายใหม่)
  const micTip = useRef(micTipStart());
  const [tipOn, setTipOn] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [reopening, setReopening] = useState(false);
  useEffect(() => {
    if (phase !== "active") return;
    micTip.current = micTipStart();
    const after = (window as unknown as { __micTipMs?: number }).__micTipMs ?? MIC_TIP_MS;
    const look = () => {
      const was = micTip.current;
      const t = local.current?.getAudioTracks()[0];
      const s = micTipStep(was, document.visibilityState === "hidden" ? null : micBroken(t), Date.now(), after);
      if (s === was) return;
      micTip.current = s;
      if (s.open !== was.open) setTipOn(s.open);
      if (s.open && !was.open) reportClientError({ area: "call", code: "info:mic_tip" });
      if (!s.since) setMicDenied(false);
    };
    const timer = setInterval(look, 500);
    return () => {
      clearInterval(timer);
      setTipOn(false);
      setMicDenied(false);
      setReopening(false);
    };
  }, [phase]);
  const closeTip = () => {
    micTip.current = { ...micTip.current, open: false, closed: true };
    setTipOn(false);
  };
  const reopenMic = async () => {
    const id = callId.current;
    setReopening(true);
    setMicDenied(false);
    await fixSoundRef.current(true, true);
    if (callId.current !== id) return;
    setReopening(false);
    if (!micBroken(local.current?.getAudioTracks()[0])) reportClientError({ area: "call", code: "info:mic_tip_ok" });
  };
  const fixSoundRef = useRef(fixSound);
  fixSoundRef.current = fixSound;

  /** ยังไม่ต่อติดในเวลานี้ = วาง + บอกเหตุ + ปุ่มโทรกลับ (ไม่ค้างเงียบ) */
  const giveUpIn = (ms: number, code: string) => {
    const id = callId.current;
    clearTimeout(answerTimer.current);
    answerTimer.current = setTimeout(() => {
      if (!id || callId.current !== id) return;
      reportClientError({ area: "call", code });
      sendWs({ t: "call", action: "hangup", callId: id });
      void cleanup(u.callLate, true);
    }, ms);
  };
  const answerMs = () => (window as unknown as { __answerMs?: number }).__answerMs ?? ANSWER_MS;

  const getMedia = async (withVideo: boolean, incoming: string | null = null) => {
    const g = gen.current;
    setSaver(dataSaverLevel());
    // เริ่มที่ 360p (ยังไม่รู้เส้นทาง) → ต่อตรง P2P ได้ค่อยขยับขึ้น 720p
    const c = videoCaps({ relay: true, saver: saver.current });
    const cfg = withVideo ? { width: { ideal: c.width }, height: { ideal: c.height }, frameRate: { ideal: c.frameRate } } : false;
    const got = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(), video: cfg });
    if (gen.current !== g) {
      for (const t of got.getTracks()) t.stop();
      throw new Error("stale");
    }
    local.current = got;
    // ไมค์ของสายเปลี่ยนได้ (Android: เลือกไมค์ "อุปกรณ์สื่อสาร" = สลับลำโพง/หูฟังโทรศัพท์/บลูทูธ · #call-audio-output)
    unregMic.current?.();
    unregMic.current = registerMic({
      track: () => local.current?.getAudioTracks()[0],
      swap: swapMicTrack,
    });
    // ผู้โทรเรียกตอนยังไม่มีจอสาย (phase idle) → <video> เล็กยังไม่ mount · ผูกซ้ำใน ref ตอน mount (bindLocal)
    bindLocal(localVideo.current);
    setCamOn(!!withVideo);
    setMicLive(true);
    if (withVideo) hadVideo.current = true;
    if (withVideo) void countCams();
    // เสียงออก: ลำโพงทุกสาย หรือหูฟังที่ต่ออยู่/ที่เลือกตอนสายเข้า (#call-out-default) — หลังได้สิทธิ์ไมค์ ชื่ออุปกรณ์จึงอ่านได้
    // สลับอุปกรณ์เสียงช้าในบางเครื่อง → ไม่ให้ถ่วงการรับสาย (สลับเสร็จทีหลังได้ ไมค์ใหม่เข้าแทนใน sender เอง)
    await Promise.race([startOutput(withVideo, incoming).catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
  };

  const makePc = async () => {
    const g = gen.current;
    const res = await fetch(`/chat/api/calls/ice?room=${encodeURIComponent(room)}`);
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "not_allowed");
    const { iceServers, forceRelay, record } = (await res.json()) as { iceServers: RTCIceServer[]; forceRelay?: boolean; record?: boolean };
    if (gen.current !== g) throw new Error("stale");
    setRecOn(!!record);
    const p = new RTCPeerConnection({ iceServers, iceTransportPolicy: forceRelay ? "relay" : "all" });
    pc.current = p;
    relayOnly.current = !!forceRelay;
    if ((window as unknown as { __callStats?: unknown[] }).__callStats) (window as unknown as { __callPc?: RTCPeerConnection }).__callPc = p; // E2E
    for (const t of local.current?.getTracks() ?? []) {
      const sender = p.addTrack(t, local.current!);
      if (t.kind === "video") camSender.current = sender;
      if (qualityOff()) {
        if (t.kind === "video") await sender.setParameters({ ...sender.getParameters(), encodings: [{ maxBitrate: 500_000 }] }).catch(() => {});
        continue;
      }
      // เสียง priority สูง · ภาพเริ่ม 360p/500k (ง3) จนรู้ว่าต่อตรง
      const c0 = videoCaps({ relay: true, saver: saver.current });
      await tuneSender(sender, t.kind === "audio" ? { maxBitrate: audioKbps() * 1000 } : { maxBitrate: c0.maxBitrate, maxFramerate: c0.frameRate });
    }
    if (!qualityOff()) await preferCodecs(p);
    p.onicecandidate = (e) => sendWs({ t: "call", action: "signal", callId: callId.current, data: { candidate: e.candidate?.toJSON() ?? null } });
    p.ontrack = (e) => {
      if (e.track.kind === "video") {
        setRemoteVideoOn(true);
        hadVideo.current = true;
        setRemoteMuted(e.track.muted);
        e.track.onended = () => setRemoteVideoOn(false);
        e.track.onmute = () => setRemoteMuted(true);
        e.track.onunmute = () => setRemoteMuted(false);
      }
      if (remoteVideo.current) remoteVideo.current.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      if (startedAt.current) void fixSoundRef.current();
    };
    p.onconnectionstatechange = () => {
      if (p.connectionState === "connected") {
        if (restartTimer.current) clearTimeout(restartTimer.current);
        restartTimer.current = null;
        setPhase("active");
        clearTimeout(answerTimer.current);
        if (!startedAt.current) {
          startedAt.current = Date.now();
          pauses.current = 0;
          void fixSoundRef.current(); // ต่อติด = ตัวเล่นต้องเล่นแล้ว ไม่งั้นขึ้นปุ่มเปิดเสียงทันที
          // #call-no-sound: 5 และ 8 วิแรก แยกสาเหตุเป็นรหัส (ตัวเลขในเครื่อง ไม่มีเสียง/เนื้อหา)
          const look = () => p.getStats().then((st) => readSound(st as unknown as Parameters<typeof readSound>[0]));
          const wait = (ms: number) => new Promise<void>((done) => void (audioTimer.current = setTimeout(done, ms)));
          void (async () => {
            await wait(5000);
            const a = await look();
            if (pc.current !== p) return;
            await fixSoundRef.current();
            await wait(3000);
            const b = await look();
            if (pc.current !== p || p.connectionState !== "connected") return;
            const v = remoteVideo.current;
            reportClientError({ area: "call", code: soundCode(a, b, !!v?.srcObject && !v.paused, outputState().kind) });
            const mic = micCode(local.current?.getAudioTracks()[0], b);
            if (mic) reportClientError({ area: "call", code: mic });
          })().catch(() => {});
        }
        void report();
        if (!statsTimer.current) statsTimer.current = setInterval(() => void report(), STATS_EVERY_MS);
        if (!uiTimer.current) uiTimer.current = setInterval(() => void report(false), 5000);
        if (!qTimer.current) {
          const measure = createLinkMeter();
          const guard = createVideoGuard();
          const idleGuard = createIdleGuard((window as unknown as { __idleAfterMs?: number }).__idleAfterMs ?? IDLE_AFTER_MS);
          qTimer.current = setInterval(() => {
            void measure(p).then((st) => {
              if (!st) return;
              setQuality(st.quality);
              const paused = guard(st.quality);
              setVideoPaused(paused);
              lastLink.current = { relay: st.relay, paused, codec: st.videoCodec };
              // ภาพนิ่ง + ไม่มีใครพูดนาน → 5fps · ขยับ/พูด = คืนทันที (แชร์จอไม่นับ)
              const cam = p.getSenders().find((x) => x.track?.kind === "video")?.track;
              const motion = cam && !shareTracks.current.includes(cam) ? sampleMotion() : null;
              const nowIdle = idleGuard({ motion, talking: ((window as unknown as { __talkLevel?: number }).__talkLevel ?? st.talkLevel) > TALK_LEVEL, now: Date.now() });
              if (nowIdle !== idleRef.current) {
                idleRef.current = nowIdle;
                setIdle(nowIdle);
              }
              if (!qualityOff()) void applyVideo(st.relay, paused, st.videoCodec);
              (window as unknown as { __callStats?: unknown[] }).__callStats?.push(st); // E2E อ่านตัวเลข
            });
          }, (window as unknown as { __qualityMs?: number }).__qualityMs ?? QUALITY_EVERY_MS);
        }
      }
      if (p.connectionState === "failed") {
        // #call-bg-keep: ลอง ICE restart 1 ครั้งก่อนจบ · pc เดิม (iceTransportPolicy relay ของผู้เยาว์คงเดิม + server ทิ้ง candidate ที่ไม่ใช่ relay)
        if (!iceRestarted.current && callId.current && pc.current === p) {
          iceRestarted.current = true;
          reportClientError({ area: "call", code: "ice_restart" });
          p.restartIce();
          if (offerer.current) {
            void (async () => {
              const offer = await p.createOffer({ iceRestart: true });
              await p.setLocalDescription(offer);
              sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "offer", sdp: wire(offer.sdp) } } });
            })().catch(() => {});
          }
          const id = callId.current;
          restartTimer.current = setTimeout(() => {
            if (callId.current !== id || p.connectionState === "connected") return;
            reportClientError({ area: "call", code: "ice_failed" });
            void cleanup(u.callEnded);
          }, (window as unknown as { __iceRestartMs?: number }).__iceRestartMs ?? 15_000);
          return;
        }
        reportClientError({ area: "call", code: "ice_failed" });
        void cleanup(u.callEnded);
      }
    };
    return p;
  };

  const onSignal = useCallback(async (data: CallSignal) => {
    const p = pc.current;
    if (!p) return;
    if (data.cam) setRemoteCamOff(data.cam === "off");
    if (data.bg) setPeerBg(data.bg === "on");
    if (data.sdp) {
      await p.setRemoteDescription(data.sdp);
      for (const c of pending.current) await p.addIceCandidate(c).catch(() => {});
      pending.current = [];
      if (data.sdp.type === "offer") {
        if (!qualityOff()) await preferCodecs(p);
        const ans = await p.createAnswer();
        await p.setLocalDescription(ans);
        sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "answer", sdp: wire(ans.sdp) } } });
      }
    } else if (data.cam) {
      setRemoteVideoOn(data.cam === "on"); // อีกฝั่งปิดกล้อง = รูปโปรไฟล์แทนภาพค้าง
    } else if (data.view) {
      // อีกฝั่งพับจอ/ไม่ได้ดู = ลดภาพที่ส่ง (ประหยัดเน็ตทั้งสองฝั่ง) · กลับมาดู = คืนความคม
      peerViewing.current = data.view === "on";
      lastCaps.current = "";
      void applyVideo(lastLink.current.relay, lastLink.current.paused, lastLink.current.codec);
    } else if (data.candidate) {
      if (p.remoteDescription) await p.addIceCandidate(data.candidate).catch(() => {});
      else pending.current.push(data.candidate);
    }
  }, [sendWs, applyVideo]);

  // พับจอ/สลับแอป/หน้าต่างเล็กมาก = บอกอีกฝั่งให้ลดภาพที่ส่งมา (เราไม่ได้ดู) · กลับมา = คืน
  useEffect(() => {
    if (phase !== "active") return;
    let last = "on";
    const tell = () => {
      const small = window.innerWidth * window.innerHeight < 200 * 150;
      // แอป/แท็บไปพื้นหลังหรือจอดับ (เว็บ + APK Capacitor = WebView ยิง visibilitychange เหมือนกัน) → หยุดส่งภาพกล้อง เสียงต่อ · กลับมาส่งต่อเอง
      const hidden = document.visibilityState === "hidden";
      if (hidden !== hiddenNow.current) {
        hiddenNow.current = hidden;
        void applyVideo(lastLink.current.relay, lastLink.current.paused, lastLink.current.codec);
      }
      const v = hidden || small ? "off" : "on";
      if (v === last) return;
      last = v;
      sendWs({ t: "call", action: "signal", callId: callId.current, data: { view: v, ...(isIos() ? { bg: hidden ? "on" : "off" } : {}) } });
    };
    document.addEventListener("visibilitychange", tell);
    window.addEventListener("resize", tell);
    return () => {
      document.removeEventListener("visibilitychange", tell);
      window.removeEventListener("resize", tell);
    };
  }, [phase, sendWs, applyVideo]);

  // #ios-call-sound
  useWakeLock(phase !== "idle" && phase !== "incoming" && isIos());
  useEffect(() => {
    if (phase !== "active") return;
    if (takeIosCallNote()) setHint(u.iosSound.keepOpen);
    const back = () => void fixSoundRef.current();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("focus", back);
    };
  }, [phase, u.iosSound.keepOpen]);

  useEffect(() => {
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t === "error" && !isCallError(m)) return; // error ของข้อความแชท (nonce · rate_limited) ต้องไม่จบสาย
      if (m.t === "error" && callId.current && phase === "outgoing") {
        reportClientError({ area: "call", code: errorCode(m.code, "call_error") });
        void cleanup(u.callErrors[m.code] ?? m.code);
        return;
      }
      if (m.t === "error" && callId.current && phase === "connecting") {
        if (m.code === "no_call" && taken.current?.acked) return; // คำตอบของ accept ที่ส่งซ้ำ (เน็ตช้า ตัวแรกถึงแล้ว) = สายยังดีอยู่
        // กดรับแล้วแต่ server ไม่มีสายนี้ (อีกฝั่งวาง/หมดเวลาไปก่อน) = ปิดจอพร้อมบอกเหตุ
        reportClientError({ area: "call", code: errorCode(m.code, "call_error") });
        void cleanup(u.callErrors[m.code] ?? u.callLate, true);
        return;
      }
      if (m.t !== "call") return;
      if (m.action === "invite") {
        const mine = taken.current;
        if (mine?.id === m.callId) {
          // ต่อ socket ใหม่แล้ว server ยังเรียกอยู่ = คำสั่งรับไปไม่ถึง (ส่งลง socket ที่ตายแล้ว) → ส่งซ้ำถ้ายังไม่ได้คำตอบ
          if (!mine.sent) sendWs({ t: "call", action: "answering", callId: mine.id });
          else
            setTimeout(() => {
              if (taken.current !== mine || mine.acked) return;
              reportClientError({ area: "call", code: "accept_lost" });
              sendWs({ t: "call", action: "accept", callId: mine.id });
            }, 1500);
          return;
        }
        if (mine) {
          // สายที่เรากดรับจบไปแล้วระหว่างหลุด และเขาโทรมาใหม่ → ปิดสายเก่า แล้วให้สายใหม่ดัง
          void cleanup().then(() => bus.dispatchEvent(new CustomEvent("msg", { detail: m })));
          return;
        }
        if (callId.current) return; // ติดสายอยู่
        callId.current = m.callId;
        setVideo(m.video);
        setNote(null);
        setSummary(null);
        setRedial(false);
        setPhase("incoming");
        announceIncomingCall(); // #photo-viewer-fix1: ปิดรูป/ตัวดูที่ทับอยู่ ให้เห็นปุ่มรับ/ปฏิเสธ
        // กดรับจากจอสายเข้าหน้าอื่นมาแล้ว (?answer=) = รับเลย ไม่ต้องกดซ้ำ
        const want = new URLSearchParams(location.search).get("answer");
        const inApp = takeWant(m.callId); // #call-stay: รับสายที่สองตอนเปิดห้องนี้อยู่แล้ว
        if (inApp || (want && want === m.callId)) {
          if (want) history.replaceState(null, "", location.pathname);
          setTimeout(() => void acceptRef.current?.(), 0);
        } else startRinging(u.incomingCallFrom.replace("{name}", peerName));
        return;
      }
      if (m.callId !== callId.current) return;
      if (m.action === "ringing") {
        // อีกฝ่ายไม่ได้เปิดห้องนี้: บอกชัดว่าส่งแจ้งเตือนแล้วหรือยังไม่เปิดแจ้งเตือน · เปิดแอปมาแล้ว (here) = ล้างข้อความ
        setRingNote(m.here ? null : m.push ? u.calleeNotOpenPushed : u.calleeNotOpenNoPush);
        return;
      }
      if (m.action === "limits") {
        // สายที่มีผู้เยาว์ผ่านเซิร์ฟเวอร์เสมอ · ถึงเพดานข้อมูล = เหลือเสียง
        if (m.relay) setNote(u.callRelayNote);
        if (m.relay) relayOnly.current = true;
        if (!m.video) {
          setVideo(false);
          setCamOn(false);
          for (const t of local.current?.getVideoTracks() ?? []) {
            t.stop();
            local.current?.removeTrack(t);
          }
          if (m.relay) setNote(`${u.callRelayNote} · ${u.callErrors.video_capped}`);
        }
        return;
      }
      if (m.action === "answering") {
        // อีกฝั่งกดรับแล้ว กำลังเปิดไมค์/เตรียมต่อ → เลิกนับ 30 วิของการเรียก
        if (phase !== "outgoing") return;
        stopRinging();
        if (ringTimer.current) clearTimeout(ringTimer.current);
        ringTimer.current = null;
        setRingNote(null);
        setAnswering(true);
        giveUpIn(answerMs() + 5000, "peer_answer_timeout");
        return;
      }
      if (m.action === "accepted" || m.action === "signal") {
        const t = taken.current;
        if (t && !t.acked) {
          t.acked = true;
          if (t.queued) reportClientError({ area: "call", code: "accept_offline" });
        }
      }
      if (m.action === "accept") {
        stopRinging();
        giveUpIn(CONNECT_MS, "connect_timeout");
        if (ringTimer.current) clearTimeout(ringTimer.current);
        ringTimer.current = null;
        setRingNote(null);
        void (async () => {
          setPhase("connecting");
          const g = gen.current;
          const p = await makePc().catch(async (e: Error) => {
            if (gen.current !== g) return null;
            reportClientError({ area: "call", code: errorCode(e, "not_allowed") });
            await cleanup(u.callErrors[e.message] ?? u.callErrors.not_allowed);
            sendWs({ t: "call", action: "hangup", callId: m.callId });
            return null;
          });
          if (!p) return;
          const offer = await p.createOffer();
          await p.setLocalDescription(offer);
          sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "offer", sdp: wire(offer.sdp) } } });
        })();
      } else if (m.action === "signal") void onSignal(m.data);
      else if (m.action === "away") setPeerAway(true);
      else if (m.action === "back") {
        setPeerAway(false);
        setPeerBg(false); // ต่อใหม่ได้ = หน้าแอปเปิดอยู่ (สัญญาณ bg:off อาจหายไปกับ socket เก่า)
      }
      else if (m.action === "decline" || m.action === "hangup" || m.action === "end") {
        const late = !!taken.current && phase === "connecting"; // กดรับแล้วแต่ไม่ทันต่อติด
        void cleanup((m.action === "end" ? u.callErrors[m.reason] : undefined) ?? (late ? u.callLate : u.callEnded), late);
      }
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  });

  const handle: CallHandle = {
    expand,
    end: () => {
      if (!callId.current) return;
      sendWs({ t: "call", action: phase === "incoming" ? "decline" : "hangup", callId: callId.current });
      void cleanup();
    },
    start: (withVideo: boolean) => {
      if (callId.current) return expand(); // #call-minimize: กดปุ่มโทรบนหัวห้องตอนย่ออยู่ = กลับจอเต็ม
      void (async () => {
        try {
          setNote(null);
          setSummary(null);
          setRedial(false);
          setVideo(withVideo);
          await getMedia(withVideo);
          callId.current = crypto.randomUUID();
          offerer.current = true;
          setPhase("outgoing");
          startRingback(); // เสียงรอสาย
          sendWs({ t: "call", action: "invite", callId: callId.current, video: withVideo });
          const id = callId.current;
          ringTimer.current = setTimeout(() => {
            if (callId.current !== id) return;
            sendWs({ t: "call", action: "hangup", callId: id, reason: "no_answer" });
            void cleanup(u.noAnswer);
          }, (window as unknown as { __ringMs?: number }).__ringMs ?? RING_MS);
        } catch {
          await cleanup(u.callErrors.permission);
        }
      })();
    },
  };
  useImperativeHandle(ref, () => handle);

  const renegotiate = async (p: RTCPeerConnection) => {
    const offer = await p.createOffer();
    await p.setLocalDescription(offer);
    sendWs({ t: "call", action: "signal", callId: callId.current, data: { sdp: { type: "offer", sdp: wire(offer.sdp) } } });
  };

  const stopShare = async () => {
    const p = pc.current;
    for (const t of shareTracks.current) t.stop();
    if (p) {
      const vs = p.getSenders().find((x) => x.track && shareTracks.current.includes(x.track));
      if (camBefore.current && vs) {
        await vs.replaceTrack(camBefore.current).catch(() => {});
        lastCaps.current = "";
      }
      else {
        for (const x of p.getSenders()) if (x.track && shareTracks.current.includes(x.track)) p.removeTrack(x);
        await renegotiate(p).catch(() => {});
      }
      // เสียงจากจอที่เพิ่มเป็น track แยก → เอาออก
      for (const x of p.getSenders()) if (x.track && x.track.kind === "audio" && shareTracks.current.includes(x.track)) p.removeTrack(x);
    }
    shareTracks.current = [];
    camBefore.current = null;
    setSharing(false);
  };

  const startShare = async () => {
    const p = pc.current;
    if (!p) return;
    const cfgRes = await fetch("/chat/api/calls/config").then((r) => r.json()).catch(() => ({}));
    if ((cfgRes as { screenCapped?: boolean }).screenCapped) return setNote(u.callErrors.screen_capped);
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: SCREEN_CAPS.frameRate } }, audio: true });
      const v = s.getVideoTracks()[0];
      const a = s.getAudioTracks()[0];
      shareTracks.current = [v, ...(a ? [a] : [])];
      v.onended = () => void stopShare();
      const camSender = p.getSenders().find((x) => x.track?.kind === "video");
      let needNego = false;
      if (camSender) {
        camBefore.current = camSender.track;
        await camSender.replaceTrack(v);
        lastCaps.current = "";
        await tuneSender(camSender, { screen: true, maxBitrate: SCREEN_CAPS.maxBitrate, maxFramerate: SCREEN_CAPS.frameRate }); // ตัวหนังสือคม เฟรมน้อย
      } else {
        const sender = p.addTrack(v, s);
        await tuneSender(sender, { screen: true, maxBitrate: SCREEN_CAPS.maxBitrate, maxFramerate: SCREEN_CAPS.frameRate });
        needNego = true;
      }
      if (a) {
        p.addTrack(a, s);
        needNego = true;
      }
      if (needNego) await renegotiate(p);
      setSharing(true);
      setMore(false); // #call-ui: แชร์แล้วกลับไปหน้าสาย
    } catch {
      setSharing(false);
    }
  };

  const countCams = async () => {
    const d = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
    setMultiCam(d.filter((x) => x.kind === "videoinput").length > 1);
  };

  /** เปิดกล้อง (ขอสิทธิ์ตอนผู้ใช้กดเท่านั้น) · มีช่องภาพอยู่แล้ว = replaceTrack · ยังไม่มี (โทรเสียง) = addTrack + renegotiate */
  const cameraOn = async (mode: "user" | "environment" = facing) => {
    setHint(null);
    if (sharing) return;
    // ผู้เยาว์/บังคับ relay + ถึงเพดานงบวันนี้ = เหลือเสียง (กฎเดิมของสายวิดีโอ)
    const cfg = (await fetch("/chat/api/calls/config").then((r) => r.json()).catch(() => ({}))) as { videoCapped?: boolean };
    if (relayOnly.current && cfg.videoCapped) return setHint(u.callErrors.video_capped);
    setSaver(dataSaverLevel());
    const c = videoCaps({ relay: true, saver: saver.current });
    let t: MediaStreamTrack;
    try {
      t = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: mode, width: { ideal: c.width }, height: { ideal: c.height }, frameRate: { ideal: c.frameRate } } })).getVideoTracks()[0];
    } catch {
      return setHint(u.camFailed);
    }
    if (!local.current) local.current = new MediaStream();
    for (const old of local.current.getVideoTracks()) {
      old.stop();
      local.current.removeTrack(old);
    }
    local.current.addTrack(t);
    bindLocal(localVideo.current);
    setVideo(true);
    setCamOn(true);
    hadVideo.current = true;
    void countCams();
    const p = pc.current;
    if (!p) return; // ยังไม่ต่อสาย: makePc จะใส่ track ให้เอง
    const tellCam = () => sendWs({ t: "call", action: "signal", callId: callId.current, data: { cam: "on" } });
    const s = camSender.current ?? p.getSenders().find((x) => x.track?.kind === "video") ?? null;
    if (s) {
      await s.replaceTrack(t).catch(() => {});
      camSender.current = s;
      lastCaps.current = "";
      void applyVideo(lastLink.current.relay, lastLink.current.paused, lastLink.current.codec);
      tellCam();
    } else {
      const ns = p.addTrack(t, local.current);
      camSender.current = ns;
      const cn = videoCaps({ relay: true, saver: saver.current });
      await tuneSender(ns, { maxBitrate: cn.maxBitrate, maxFramerate: cn.frameRate });
      if (!qualityOff()) await preferCodecs(p);
      await renegotiate(p);
      tellCam();
    }
  };

  /** ปิดกล้อง: หยุดกล้องจริง (ไฟกล้องดับ) · ช่องภาพคงไว้ (replaceTrack null) เปิดใหม่ไม่ต้อง renegotiate */
  const cameraOff = async () => {
    const t = local.current?.getVideoTracks()[0];
    if (t) {
      const s = camSender.current ?? pc.current?.getSenders().find((x) => x.track === t) ?? null;
      if (s) await s.replaceTrack(null).catch(() => {});
      t.stop();
      local.current?.removeTrack(t);
    }
    if (pc.current) sendWs({ t: "call", action: "signal", callId: callId.current, data: { cam: "off" } });
    setCamOn(false);
  };

  /** สลับประหยัดเน็ตในสาย (จำค่าใน localStorage เหมือนหน้าตั้งค่า) · setParameters อย่างเดียว ไม่ renegotiate */
  const toggleSaver = () => {
    setSaverPref(saver.current !== "off" ? "off" : "on");
    setSaver(dataSaverLevel());
    const a = pc.current?.getSenders().find((x) => x.track?.kind === "audio");
    if (a && !qualityOff()) void tuneSender(a, { maxBitrate: audioKbps() * 1000 });
    lastCaps.current = "";
    if (!qualityOff()) void applyVideo(lastLink.current.relay, lastLink.current.paused, lastLink.current.codec);
  };
  const saving = saverUi !== "off";
  const relayMb = relay ? relaySavingMbMin(saving ? saverUi : "saver", video || remoteVideoOn) : 0;

  const tapShare = () => {
    if (!canShareScreen()) return setHint(shotHint(u)); // มือถือส่วนใหญ่: ปุ่มไม่ซ่อน บอกวิธีที่ทำได้จริง (ภาพหน้าจอ → แชร์เข้า Arena)
    if (phase !== "active") return setHint(u.shareAfterConnect);
    setHint(null);
    void (sharing ? stopShare() : startShare());
  };

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 8000);
    return () => clearTimeout(t);
  }, [hint]);

  // #call-native-state: active (กล้องเปิด = video) / ended · เปิด-ปิดกล้องกลางสาย = ส่งใหม่ · ออกจากหน้า = ended
  useEffect(() => {
    nativeCallState(micLive ? "active" : "ended", micLive && camOn);
  }, [micLive, camOn]);
  useEffect(() => {
    const leave = () => nativeCallState("ended");
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  // แอปกดวางจากแจ้งเตือน = เหมือนกดปุ่มวาง (สายเข้ายังไม่รับ = ปฏิเสธ)
  useEffect(
    () =>
      onNativeHangup(() => {
        if (!callId.current) return;
        sendWs({ t: "call", action: phase === "incoming" ? "decline" : "hangup", callId: callId.current });
        void cleanup(u.callEnded);
      }),
    [phase, sendWs, cleanup, u.callEnded],
  );

  const accept = async () => {
    const id = callId.current;
    if (!id || taken.current) return; // แตะรัว = รับครั้งเดียว
    const t: Taken = { id, at: Date.now(), sent: false, queued: false, acked: false };
    taken.current = t;
    const g = gen.current;
    stopRinging();
    setPhase("connecting");
    // #call-answer-silent: บอกคนโทรทันทีว่ากดรับแล้ว · accept (เริ่มส่ง SDP/เสียง) ยังรอไมค์ + ตรวจสิทธิ์ที่ /calls/ice เหมือนเดิม
    sendWs({ t: "call", action: "answering", callId: id });
    giveUpIn(answerMs(), "answer_timeout");
    try {
      await getMedia(video, id);
      await makePc();
      if (gen.current !== g) return;
      t.queued = sendWs({ t: "call", action: "accept", callId: id }) === false;
      t.sent = true;
      const s = (Date.now() - t.at) / 1000;
      if (s >= 2) reportClientError({ area: "call", code: `accept_slow:${s < 5 ? "2_5" : s < 10 ? "5_10" : s < 20 ? "10_20" : "20_30"}` });
      giveUpIn(CONNECT_MS, "connect_timeout");
    } catch (e) {
      if (gen.current !== g) return; // สายจบไปแล้วระหว่างรอ
      sendWs({ t: "call", action: "decline", callId: callId.current });
      reportClientError({ area: "call", code: errorCode(e, e instanceof Error && /^[A-Za-z]{1,40}$/.test(e.name) ? `start:${e.name.toLowerCase()}` : "start_failed") });
      await cleanup(u.callErrors[e instanceof Error ? e.message : ""] ?? u.callErrors.permission);
    }
  };

  const acceptRef = useRef<(() => Promise<void>) | null>(null);
  acceptRef.current = accept;

  const rec = useCallRecord({
    u,
    bus,
    active: phase === "active",
    enabled: recOn,
    callId,
    peerName,
    peerId,
    peerAway,
    sendWs,
    tracks: () => [local.current?.getAudioTracks()[0], ...(pc.current?.getReceivers().map((r) => r.track) ?? []).filter((t) => t?.kind === "audio")],
  });
  endRec.current = rec.end;
  syncRec.current = rec.sync;

  const live = phase !== "idle";
  // แผ่น "เพิ่มเติม" (แชร์จอ · ประหยัดเน็ต · ขนาดตัวหนังสือ) · จบสาย = ปิดแผ่นด้วย
  const moreBtn = useRef<HTMLButtonElement | null>(null);
  const closeMore = useCallback(() => {
    setMore(false);
    setTimeout(() => moreBtn.current?.focus({ preventScroll: true }), 0);
  }, []);
  useEffect(() => {
    if (!live) setMore(false);
  }, [live]);
  const [textSize, setTextSize] = useCallText();
  useEffect(() => (live ? attachOutput(remoteVideo.current) : undefined), [live]);

  const showRemote = (video || remoteVideoOn) && phase === "active" && !remoteCamOff && !remoteMuted;
  const seeRemote = showRemote && remoteFrame;
  const float = useMiniVideo(root, mini && showRemote, expand, place);
  // เวลาคุยนับจากจุดเดียว จอเต็มกับแถบจึงตรงกัน
  const liveAt = useMemo(() => (phase === "active" ? Date.now() : 0), [phase]);

  if (phase === "idle")
    return note || summary ? (
      <div className="call-ended" data-text={textSize} data-testid="call-ended">
        {note && (
          <p className="call-ended-note" onClick={() => setNote(null)}>
            <Icon name="phone-off" size={18} />
            {note}
          </p>
        )}
        {redial && here && (
          <button type="button" className="btn btn-primary call-redial" data-testid="call-redial" onClick={() => handle.start(video)}>
            <Icon name={video ? VIDEO_ICON : PHONE_ICON} size={18} /> {u.callBack}
          </button>
        )}
        {summary && (
          // #call-data-saver-2: สรุปท้ายสาย (คำนวณในเครื่อง) · ผู้ใช้เลือกเปิดประหยัดเอง
          <p className="help call-summary" role="status" data-testid="call-summary">
            <span>
              {(summary.saving ? u.callSummaryOn : u.callSummaryUsed).replace("{mb}", String(summary.mb))}
              {summary.saverMb !== null && u.callSummarySaver.replace("{mb}", String(summary.saverMb))}
            </span>
            {summary.saverMb !== null && (
              <button
                type="button"
                className="call-saver"
                data-testid="call-summary-enable"
                onClick={() => {
                  setSaverPref("on");
                  setSummary(null);
                  setNote(u.callSummaryEnabled);
                }}
              >
                <Icon name="leaf" size={16} />
                {u.callSummaryEnable}
              </button>
            )}
            <button type="button" className="call-summary-x" aria-label={u.close} title={u.close} onClick={() => setSummary(null)}>
              <Icon name="x" size={16} />
            </button>
          </p>
        )}
      </div>
    ) : null;

  const media = seeRemote || !!shot;
  const hintEl = hint && (
    <p className="call-hint" role="status" data-testid="call-hint" onClick={() => setHint(null)}>
      {hint}
    </p>
  );
  const toggleMute = () => {
    const a = local.current?.getAudioTracks()[0];
    if (a) a.enabled = muted;
    setMuted(!muted);
  };
  const hangUp = () => {
    sendWs({ t: "call", action: "hangup", callId: callId.current });
    void cleanup(u.callEnded);
  };
  const backNoteEl = backNote && (
    <span className="call-ring-note" data-testid="call-back-note" role="status">
      {u.callBackBlocked}
    </span>
  );
  const soundEl = (
    <>
      <RecBar u={u} rec={rec} name={peerName} />
      {peerBg && !peerAway && (
        <span className="call-ring-note" data-testid="call-peer-bg" role="status">
          {u.iosSound.peerBg.replace("{name}", peerName)}
        </span>
      )}
      {tipOn && (
        <div className="mic-tip" role="status" data-testid="mic-tip">
          <Icon name="mic-off" size={18} />
          <span className="mic-tip-tx">{micDenied ? u.micTip.denied : u.micTip.text}</span>
          <button type="button" className="btn btn-primary" disabled={reopening} data-testid="mic-tip-open" onClick={() => void reopenMic()}>
            {u.micTip.open}
          </button>
          <button type="button" className="mic-tip-x" aria-label={u.micTip.close} title={u.micTip.close} data-testid="mic-tip-close" onClick={closeTip}>
            <Icon name="x" size={18} />
          </button>
        </div>
      )}
      {soundStuck && !tipOn && micDenied && <span className="call-ring-note" role="status">{u.micTip.denied}</span>}
      {soundStuck && !tipOn && (
        <button type="button" className="btn btn-primary call-resume" data-testid="call-resume" onClick={() => void fixSound(true)}>
          {u.iosSound.resume}
        </button>
      )}
    </>
  );
  return (
    <div ref={root} className="call-overlay call-ui" role={mini ? "region" : "dialog"} aria-label={u.callVideo} data-mini={mini ? "1" : undefined} data-text={textSize} data-phase={phase} data-media={media ? "1" : undefined} data-shot={shot ? "1" : undefined} data-self={video ? "1" : undefined}>
      {viewing && showRemote && <ScreenViewer stream={viewing} title={u.viewerTitle} labels={{ close: u.viewerClose, hint: u.viewerZoomHint }} onClose={() => setViewing(null)} />}
      <video
        ref={remoteVideo}
        className="call-remote"
        autoPlay
        playsInline
        title={u.fullscreen}
        onClick={(e) => e.currentTarget.srcObject instanceof MediaStream && setViewing(e.currentTarget.srcObject)}
        data-testid="call-remote"
        onLoadedData={seeFrame}
        onResize={seeFrame}
        onPlaying={seeFrame}
        onTimeUpdate={seeFrame}
        onEmptied={seeFrame}
        onPause={onRemotePause}
        {...float.handlers}
        // ยังไม่มีเฟรม = โปร่งใส ไม่ใช่ display:none (Safari ไม่ถอดภาพให้ element ที่ซ่อน)
        style={{ display: showRemote ? "block" : "none", ...float.style, ...(seeRemote ? {} : { opacity: 0, pointerEvents: "none" }) }}
      />
      {mini && showRemote && !seeRemote && (
        <div className="call-remote call-remote-wait" data-testid="call-remote-wait" {...float.handlers} style={float.style}>
          <Avatar name={peerName} src={peerAvatar} size={56} />
        </div>
      )}
      {mini && (
        // แตะตรงไหนของแถบก็ขยาย (ยกเว้นปุ่ม) · แป้นพิมพ์/โปรแกรมอ่านจอใช้ปุ่มขยาย
        <div className="call-mini" data-testid="call-mini" onClick={(e) => !(e.target as Element).closest("button") && expand()}>
          <div className="call-mini-row">
            <div className="call-mini-open" data-testid="call-mini-open">
              <Icon name={video ? VIDEO_ICON : PHONE_ICON} />
              <span className="call-mini-tx">
                <b>{peerName}</b>
                <span className="call-mini-st" data-testid="call-mini-status">
                  {peerAway ? u.callPeerReconnecting : phase === "active" ? <CallTimer t0={liveAt} testId="call-mini-timer" /> : phase === "outgoing" && !answering ? u.calling : "…"}
                </span>
              </span>
            </div>
            <div className="call-mini-btns">
              <button ref={miniOpen} type="button" className="call-mini-btn grow" aria-label={`${u.callUi.expandShort} · ${u.callUi.expand}`} title={u.callUi.expand} data-testid="call-expand" onClick={expand}>
                <Icon name="maximize" />
                <span>{u.callUi.expandShort}</span>
              </button>
              <button type="button" className={`call-mini-btn${muted ? " on" : ""}`} aria-pressed={muted} aria-label={muted ? u.unmute : u.mute} title={muted ? u.unmute : u.mute} data-testid="call-mini-mute" onClick={toggleMute}>
                <Icon name={muted ? "mic-off" : "mic"} />
              </button>
              <button type="button" className="call-mini-btn end" aria-label={u.hangup} title={u.hangup} data-testid="call-mini-end" onClick={hangUp}>
                <Icon name="phone-off" />
              </button>
            </div>
          </div>
          {backNoteEl}
        </div>
      )}
      {rec.ui.s === "asked" && <RecAsk u={u} name={peerName} onAnswer={rec.answer} />}
      {mini && <div className="call-mini-sound">{soundEl}</div>}
      {full && (
        <button ref={miniBtn} type="button" className="call-min" aria-label={u.callUi.minimize} title={u.callUi.minimize} data-testid="call-minimize" onClick={minimize}>
          <Icon name="chevron-down" size={28} />
        </button>
      )}
      {shot && (
        <div className="call-shot" data-testid="call-shot">
          <img src={shot.src} alt={u.callShotFrom.replace("{name}", peerName).replace("{ago}", "")} onClick={(e) => void (rec.ui.s === "on" ? undefined : e.currentTarget.requestFullscreen?.().catch(() => {}))} />
          <span className="call-shot-label" data-testid="call-shot-label">
            {u.callShotFrom.replace("{name}", peerName).replace("{ago}", agoText(shot.at))}
          </span>
          <button type="button" className="call-shot-close" aria-label={u.callShotClose} title={u.callShotClose} onClick={closeShot}>
            <Icon name="x" />
          </button>
        </div>
      )}
      {video && (
        <div className="call-local" data-testid="call-local" data-off={camOn ? undefined : "1"}>
          {camOn ? (
            <video
              ref={bindLocal}
              autoPlay
              playsInline
              muted
              data-testid="call-self"
              style={{ transform: facing === "user" ? "scaleX(-1)" : undefined }}
            />
          ) : (
            <Icon name="video-off" />
          )}
        </div>
      )}
      {camOn && multiCam && phase !== "incoming" && (
        <button
          type="button"
          className="call-flip"
          aria-label={u.camFlip}
          title={u.camFlip}
          data-testid="call-flip"
          onClick={() => {
            const f = facing === "user" ? "environment" : "user";
            setFacing(f);
            void cameraOn(f);
          }}
        >
          <Icon name="camera" />
        </button>
      )}
      <div className="call-main">
        {phase === "active" && quality && (
          <span className={`call-quality q-${quality}`} data-quality={quality}>
            <span className="bars" aria-hidden><i /><i /><i /></span>
            <span>{u.callQuality[quality]}</span>
          </span>
        )}
        {!seeRemote && (
          <div className="call-center">
            <CallScene mood={phase === "incoming" ? "ring" : phase === "active" && !muted && !peerAway ? "live" : "still"}>
              <Avatar name={peerName} src={peerAvatar} size={112} />
            </CallScene>
            <h2>{peerName}</h2>
          </div>
        )}
        {/* #call-ui-polish: 1 บรรทัดที่ 360–412px (คำสั้น) · แตะ = ดูเต็ม */}
        <div className={`call-status${statusFull ? " full" : ""}`} data-testid="call-status">
          {(phase === "active" || muted) && (
            <span className="call-time">
              {phase === "active" && <CallTimer t0={liveAt} />}
              {muted && <span className="call-muted" role="status" data-testid="call-muted-note">{u.callUi.mutedNote}</span>}
            </span>
          )}
          <button type="button" className="call-status-line" aria-expanded={phase === "active" ? statusFull : undefined} disabled={phase !== "active"} title={u.callStatusMore} onClick={() => setStatusFull((v) => !v)}>
            {phase === "incoming" ? (video ? u.incomingVideo : u.incomingCall) : phase === "outgoing" && !answering ? u.calling : phase === "active" ? u.connected : u.callAnswering}
            {phase === "active" && relay !== null && ` · ${relay ? u.viaTurn : u.direct} · ${statusFull ? `${u.dataUsed} ` : ""}${usedMb} MB`}
            {phase === "active" && relay !== null && rateMb !== null && <span data-testid="call-rate"> · {rateMb} {u.mbPerMin}</span>}
            {sharing && ` · ${u.sharingScreen}`}
            {phase === "active" && saving && statusFull && <span className="help"> · {u.dataSaverOnNote}</span>}
            {phase === "active" && idle && statusFull && <span className="help" data-testid="call-idle"> · {u.idleFpsNote}</span>}
            {phase === "active" && statusFull && relay && relayMb > 0 && (
              <span className="help" data-testid="call-relay-saving"> · {(saving ? u.relaySaved : u.relaySaveHint).replace("{mb}", String(relayMb))}</span>
            )}
          </button>
          {phase !== "incoming" && !video && !remoteVideoOn && <OutputLine u={u} />}
          {phase === "active" && videoPaused && (video || remoteVideoOn) && <span className="call-ring-note">{u.videoPausedWeak}</span>}
          {phase === "outgoing" && ringNote && <span className="call-ring-note">{ringNote}</span>}
          {!mini && backNoteEl}
          {!mini && soundEl}
          {peerAway && (
            <span className="call-ring-note" data-testid="call-peer-away" role="status">
              {u.callPeerReconnecting}
            </span>
          )}
        </div>
        {!more && hintEl}
      </div>
      <div className={`call-bottom${more ? " more" : ""}`}>
        {more && (
          <CallMore u={u} size={textSize} onSize={setTextSize} onClose={closeMore}>
            <button type="button" className="call-item" aria-pressed={sharing} data-testid="call-share" data-support={canShareScreen() ? "1" : "0"} onClick={tapShare}>
              <Icon name="monitor-up" />
              <span>{sharing ? u.stopShare : u.shareScreen}</span>
            </button>
            {hintEl}
            {rec.able && (
              <button
                type="button"
                className={`call-item rec${rec.ui.s === "on" ? " on" : ""}`}
                aria-pressed={rec.ui.s === "on"}
                data-testid="call-rec"
                disabled={rec.ui.s === "asked"}
                onClick={() => {
                  if (rec.ui.s === "off") rec.ask();
                  else rec.stop();
                  closeMore();
                }}
              >
                <Icon name="mic" />
                <span>{rec.ui.s === "off" || rec.ui.s === "asked" ? u.callRec.ask : rec.ui.s === "asking" ? u.callRec.waiting.replace("{name}", peerName) : u.callRec.stop}</span>
              </button>
            )}
            {phase === "active" && (
              <button
                type="button"
                className={`call-item save${saving ? " on" : ""}`}
                aria-pressed={saving}
                title={saving ? u.dataSaverTurnOff : u.dataSaverTurnOn}
                data-testid="call-saver"
                data-level={saverUi}
                onClick={toggleSaver}
              >
                <Icon name="leaf" />
                <span>{u.dataSaverOnNote}</span>
                <b>{saving ? u.dataSaverOpts.on : u.dataSaverOpts.off}</b>
              </button>
            )}
          </CallMore>
        )}
        <CallActions ringing={phase === "incoming"}>
          {phase === "incoming" ? (
            <>
              <SpeakerButton u={u} ring={callId.current ?? "?"} />
              <button
                type="button"
                className="call-btn end"
                onClick={() => {
                  sendWs({ t: "call", action: "decline", callId: callId.current });
                  void cleanup();
                }}
              >
                <span className="cb-ic"><Icon name="phone-off" /></span>
                <span className="cb-tx">{u.decline}</span>
              </button>
              <button type="button" className="call-btn ok" onClick={() => void accept()}>
                <span className="cb-ic"><Icon name={PHONE_ICON} /></span>
                <span className="cb-tx">{u.accept}</span>
              </button>
            </>
          ) : (
            <>
              <SpeakerButton u={u} />
              {/* #call-ui-polish: ป้าย = สถานะตอนนี้ (ไม่กำกวม) · title = สิ่งที่จะเกิดเมื่อกด */}
              <button
                type="button"
                className={`call-btn mic${muted ? " on" : ""}`}
                aria-pressed={muted}
                title={muted ? u.unmute : u.mute}
                data-testid="call-mute"
                onClick={toggleMute}
              >
                <span className="cb-ic"><Icon name={muted ? "mic-off" : "mic"} /></span>
                <span className="cb-tx">{muted ? u.micState.off : u.micState.on}</span>
              </button>
              <button
                type="button"
                className={`call-btn cam${camOn ? " live" : ""}`}
                aria-pressed={camOn}
                title={camOn ? u.camOff : u.camOn}
                data-testid="call-cam"
                disabled={sharing}
                onClick={() => void (camOn ? cameraOff() : cameraOn())}
              >
                <span className="cb-ic"><Icon name={camOn ? VIDEO_ICON : "video-off"} /></span>
                <span className="cb-tx">{camOn ? u.camState.on : u.camState.off}</span>
              </button>
              <button ref={moreBtn} type="button" className="call-btn" aria-expanded={more} aria-haspopup="dialog" data-testid="call-more" onClick={() => setMore(true)}>
                <span className="cb-ic"><Icon name="ellipsis" /></span>
                <span className="cb-tx">{u.callUi.more}</span>
              </button>
              <button
                type="button"
                className="call-btn end"
                onClick={hangUp}
              >
                <span className="cb-ic"><Icon name="phone-off" /></span>
                <span className="cb-tx">{u.hangup}</span>
              </button>
            </>
          )}
        </CallActions>
      </div>
    </div>
  );
});

/** #call-ui: เวลาคุย นับตั้งแต่สายต่อติดบนเครื่องนี้ (แสดงผลอย่างเดียว ไม่เกี่ยวกับตัวนับข้อมูล/ประวัติสาย) */
function CallTimer({ t0, testId = "call-timer" }: { t0: number; testId?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="call-timer" role="timer" aria-live="off" data-testid={testId}>
      {callDur(Math.max(0, Math.floor((now - t0) / 1000)))}
    </span>
  );
}

/**
 * คำแนะนำเมื่อเบราว์เซอร์แชร์จอสดไม่ได้ (feature detection เท่านั้น · ไม่ดู user-agent):
 * แชร์ไฟล์ภาพได้ (Web Share Level 2 = Android Chrome ส่วนใหญ่) → บอกวิธีถ่ายภาพหน้าจอแล้วแชร์เข้า Arena · ยังไม่ได้ติดตั้งแอป = ชวนติดตั้งก่อน
 */
export function shotHint(u: UI): string {
  if (typeof navigator === "undefined" || typeof File === "undefined") return u.shareUnsupported;
  let files = false;
  try {
    files = !!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] });
  } catch {
    files = false;
  }
  if (!files) return u.shareUnsupported;
  const installed = typeof matchMedia !== "undefined" && matchMedia("(display-mode: standalone)").matches;
  // #brand-aaiixz-chat: ชื่อในเมนูแชร์ = ชื่อที่เครื่องแสดงจริง · แอป Android = AaiixZ · PWA จากเว็บแชท = AaiixZ Chat
  const app = isArenaApp(navigator.userAgent) ? APP_SHARE_NAME.android : APP_SHARE_NAME.pwa;
  const hint = u.shareShotHint.replace("{app}", app);
  return installed || isArenaApp(navigator.userAgent) ? hint : `${hint} · ${u.shareShotInstall.replace("{app}", app)}`;
}
