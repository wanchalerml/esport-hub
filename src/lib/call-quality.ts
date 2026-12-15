/**
 * คุณภาพสาย (#esport-call-quality) — ใช้ทั้งโทร 1:1 (P2P/TURN) และห้องกลุ่ม (SFU)
 * - เสียง: Opus mono 24–32 kbps + DTX (เงียบไม่ส่ง) + in-band FEC (RED ไว้ลำดับรอง: ส่งซ้ำ ×2) · ตัดเสียงรบกวน/เสียงสะท้อน/ปรับระดับ ·
 *   เสียงสำคัญกว่าภาพ (priority high) — เน็ตแย่ = ลดภาพก่อน
 * - ภาพ: codec คมสุดต่อบิตที่เครื่องเข้ารหัสด้วย hardware ได้ (AV1 → VP9 → H.264) ไม่มี = VP8 (เบาสุดบนเครื่องรุ่นต่ำ) ·
 *   maintain-framerate (เน็ตช้า = ลดความละเอียดก่อนลดเฟรม) · แชร์จอ = contentHint detail + maintain-resolution
 * - ความละเอียด: 1:1 P2P ≤ 720p · ผ่าน TURN/กลุ่ม = กฎ ง3 เดิม (360p) · ประหยัดเน็ต = 360p 300 kbps
 */
import {
  callSummary,
  createIdleGuard,
  IDLE_AFTER_MS,
  IDLE_FPS,
  motionScore,
  TALK_LEVEL,
  AUDIO_KBPS,
  AUDIO_SAVER_KBPS,
  createVideoGuard,
  mbPerMin,
  rate,
  relaySavingMbMin,
  saverLevel,
  scaleFor,
  SCREEN_CAPS,
  tuneOpus,
  videoActive,
  videoCaps,
  type NetInfo,
  type Quality,
  type SaverLevel,
  type SaverPref,
} from "./call-quality-core";
export { callSummary, createIdleGuard, IDLE_AFTER_MS, IDLE_FPS, motionScore, TALK_LEVEL };
export { AUDIO_KBPS, AUDIO_SAVER_KBPS, createVideoGuard, mbPerMin, rate, relaySavingMbMin, scaleFor, SCREEN_CAPS, tuneOpus, videoActive, videoCaps, type Quality, type SaverLevel, type SaverPref };

export function audioConstraints(): MediaTrackConstraints {
  return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
}

// ───── ประหยัดเน็ต: auto = เปิดเองบนเน็ตมือถือ/Save-Data ─────
export const SAVER_KEY = "call-saver";
export function saverPref(): SaverPref {
  try {
    const v = localStorage.getItem(SAVER_KEY);
    return v === "on" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}
export function setSaverPref(v: SaverPref) {
  try {
    localStorage.setItem(SAVER_KEY, v);
  } catch {
    // ไม่มีที่เก็บ
  }
}
/** โหมดตอนนี้ (#call-data-saver): auto = cellular / saveData / effectiveType ไม่ใช่ 4g · 3g ลงไป = ประหยัดมาก */
export function dataSaverLevel(): SaverLevel {
  const c = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { connection?: NetInfo }).connection;
  return saverLevel(saverPref(), c ?? null);
}
export function dataSaverOn(): boolean {
  return dataSaverLevel() !== "off";
}

type Caps = { mimeType: string; sdpFmtpLine?: string; clockRate: number; channels?: number };
const isMobile = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

/** ลำดับ codec ภาพ: ที่เครื่องเข้ารหัสแบบประหยัดพลังงาน (hardware) ได้ก่อน · ไม่รู้ = VP8 ก่อน (กันเครื่องรุ่นต่ำร้อน) */
export async function videoCodecOrder(): Promise<string[]> {
  const mc = (navigator as Navigator & { mediaCapabilities?: MediaCapabilities }).mediaCapabilities;
  const efficient = async (contentType: string) => {
    if (!mc?.encodingInfo) return false;
    try {
      const r = await mc.encodingInfo({ type: "webrtc", video: { contentType, width: 640, height: 360, bitrate: 500_000, framerate: 24 } } as MediaEncodingConfiguration);
      return r.supported && r.powerEfficient;
    } catch {
      return false;
    }
  };
  const [av1, vp9, h264] = await Promise.all([efficient("video/AV1"), efficient("video/VP9"), efficient("video/H264")]);
  const order: string[] = [];
  if (av1) order.push("video/AV1");
  if (vp9) order.push("video/VP9");
  if (h264) order.push("video/H264");
  // คอมแรงพอเข้ารหัส VP9 ด้วยซอฟต์แวร์ได้ (คมกว่า VP8 ~30% ที่บิตเท่ากัน) · มือถือไม่มี hardware = VP8 เบาสุด
  if (!isMobile() && !vp9) order.push("video/VP9");
  order.push("video/VP8", "video/H264", "video/VP9", "video/AV1");
  return [...new Set(order)];
}

function sortCaps(all: Caps[], order: string[]): Caps[] {
  const rank = (c: Caps) => {
    const i = order.findIndex((m) => m.toLowerCase() === c.mimeType.toLowerCase());
    return i < 0 ? order.length : i;
  };
  return [...all].sort((a, b) => rank(a) - rank(b));
}

/** ตั้งลำดับ codec ของ transceiver (เสียง: Opus+FEC · ภาพ: ตาม videoCodecOrder) — เบราว์เซอร์ที่ไม่รองรับ = ข้าม */
export async function preferCodecs(pc: RTCPeerConnection) {
  const order = await videoCodecOrder();
  for (const tr of pc.getTransceivers()) {
    const kind = tr.sender.track?.kind ?? tr.receiver.track?.kind;
    if (!kind || typeof tr.setCodecPreferences !== "function") continue;
    const caps = (RTCRtpReceiver.getCapabilities?.(kind)?.codecs ?? []) as Caps[];
    if (!caps.length) continue;
    try {
      // เสียง: Opus + in-band FEC (เพิ่มบิตน้อย) ก่อน · RED ไว้ลำดับรองเพราะส่งซ้ำ ≈ ×2 บิตเสียง (วัดแล้ว 49 → 103 kbps)
      if (kind === "audio") tr.setCodecPreferences(sortCaps(caps, ["audio/opus", "audio/red"]) as RTCRtpCodec[]);
      else tr.setCodecPreferences(sortCaps(caps, order) as RTCRtpCodec[]);
    } catch {
      // บางเบราว์เซอร์ไม่ยอมลำดับนี้ = ใช้ค่าเดิม
    }
  }
}

/** ตั้งพารามิเตอร์ sender: เสียง priority สูง · ภาพเพดานบิต + ลดความละเอียดก่อนเฟรม (กล้อง) / คงความคม (แชร์จอ) */
export async function tuneSender(sender: RTCRtpSender, opts: { maxBitrate?: number; maxFramerate?: number; screen?: boolean; scaleDown?: number; active?: boolean } = {}) {
  const track = sender.track;
  if (!track) return;
  const p = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
  if (!p.encodings?.length) p.encodings = [{}];
  const e = p.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string };
  if (track.kind === "audio") {
    e.priority = "high";
    e.networkPriority = "high";
    if (opts.maxBitrate) e.maxBitrate = opts.maxBitrate;
  } else {
    if (opts.maxBitrate) e.maxBitrate = opts.maxBitrate;
    if (opts.maxFramerate) e.maxFramerate = opts.maxFramerate;
    if (opts.scaleDown) e.scaleResolutionDownBy = opts.scaleDown;
    else delete e.scaleResolutionDownBy;
    if (opts.active !== undefined) e.active = opts.active;
    e.priority = "low";
    e.networkPriority = "low";
    p.degradationPreference = opts.screen ? "maintain-resolution" : "maintain-framerate";
    try {
      track.contentHint = opts.screen ? "detail" : "motion";
    } catch {
      // ไม่รองรับ contentHint
    }
  }
  await sender.setParameters(p).catch(() => {});
}

/** ตัววัดสัญญาณในสาย (getStats ในเครื่อง ไม่มีคำขอ) */
export interface LinkStats {
  quality: Quality;
  rttMs: number | null;
  lossPct: number;
  outKbps: number | null; // แบนด์วิดท์ขาออกที่ประเมินได้
  audioKbps: number;
  videoKbps: number;
  relay: boolean;
  /** codec ภาพที่ส่งอยู่ (เช่น video/VP9) */
  videoCodec: string | null;
  /** ระดับเสียงสูงสุดตอนนี้ (ไมค์เรา/เสียงอีกฝั่ง · 0–1) — ใช้ดูว่ามีคนพูดไหม (#call-data-saver-2) */
  talkLevel: number;
}

/** RTCStatsReport แบบหลวม (ใช้ได้ทั้งเบราว์เซอร์และเทสต์ที่ไม่มี DOM types) */
type StatRow = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type StatsLike = { forEach(cb: (s: StatRow) => void): void; get(id: string): StatRow | undefined };

export function createLinkMeter() {
  let prev: { t: number; aBytes: number; vBytes: number; lost: number; recv: number } | null = null;
  return async function measure(pc: RTCPeerConnection): Promise<LinkStats | null> {
    let stats: StatsLike;
    try {
      stats = (await pc.getStats()) as unknown as StatsLike;
    } catch {
      return null;
    }
    let rtt: number | null = null;
    let out: number | null = null;
    let aBytes = 0;
    let vBytes = 0;
    let lost = 0;
    let recv = 0;
    let pairId: string | undefined;
    let relay = false;
    let videoCodec: string | null = null;
    let talkLevel = 0;
    stats.forEach((s) => {
      if (s.type === "transport" && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
    });
    stats.forEach((s) => {
      if (s.type === "candidate-pair" && (s.id === pairId || (!pairId && s.nominated && s.state === "succeeded"))) {
        if (typeof s.currentRoundTripTime === "number") rtt = s.currentRoundTripTime * 1000;
        if (typeof s.availableOutgoingBitrate === "number") out = s.availableOutgoingBitrate / 1000;
        relay = stats.get(s.localCandidateId)?.candidateType === "relay" || stats.get(s.remoteCandidateId)?.candidateType === "relay";
      }
      if ((s.type === "inbound-rtp" || s.type === "media-source") && s.kind === "audio" && typeof s.audioLevel === "number") talkLevel = Math.max(talkLevel, s.audioLevel);
      if (s.type === "inbound-rtp") {
        lost += Math.max(0, s.packetsLost ?? 0);
        recv += s.packetsReceived ?? 0;
        if (s.kind === "audio") aBytes += s.bytesReceived ?? 0;
        else vBytes += s.bytesReceived ?? 0;
      }
      if (s.type === "outbound-rtp" && s.kind === "video" && s.codecId) videoCodec = stats.get(s.codecId)?.mimeType ?? videoCodec;
      if (s.type === "outbound-rtp") {
        if (s.kind === "audio") aBytes += s.bytesSent ?? 0;
        else vBytes += s.bytesSent ?? 0;
      }
    });
    const now = performance.now();
    let lossPct = 0;
    let audioKbps = 0;
    let videoKbps = 0;
    if (prev) {
      const dt = (now - prev.t) / 1000;
      const dLost = lost - prev.lost;
      const dRecv = recv - prev.recv;
      lossPct = dLost + dRecv > 0 ? (dLost / (dLost + dRecv)) * 100 : 0;
      if (dt > 0) {
        audioKbps = ((aBytes - prev.aBytes) * 8) / 1000 / dt;
        videoKbps = ((vBytes - prev.vBytes) * 8) / 1000 / dt;
      }
    }
    prev = { t: now, aBytes, vBytes, lost, recv };
    return { quality: rate(rtt, lossPct, out), rttMs: rtt, lossPct, outKbps: out, audioKbps, videoKbps, relay, videoCodec, talkLevel };
  };
}

