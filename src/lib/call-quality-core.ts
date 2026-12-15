/** ส่วนคำนวณล้วน ๆ ของ #esport-call-quality (ไม่ใช้ DOM — ทดสอบใน workerd ได้) */
export type Quality = "good" | "fair" | "weak";

export const AUDIO_KBPS = 32; // เสียงพูด (ประหยัดเน็ต 24)
export const AUDIO_SAVER_KBPS = 24;

/**
 * โหมดประหยัดเน็ต (#call-data-saver)
 * - off = ปกติ (Wi-Fi/4g) แต่มีเพดาน 720p 24fps ~800 kbps
 * - saver = 360p 15fps ~250 kbps · saver3g = 270p 15fps ~150 kbps (เน็ต 3g ลงไป)
 */
export type SaverLevel = "off" | "saver" | "saver3g";
export type SaverPref = "auto" | "on" | "off";
/** navigator.connection แบบหลวม (Chrome/Android WebView มี · Safari/Firefox ไม่มี = ถือว่าไม่รู้) */
export interface NetInfo {
  type?: string;
  saveData?: boolean;
  effectiveType?: string;
}
const SLOW = new Set(["slow-2g", "2g", "3g"]);

/** เลือกโหมดจากค่าที่ผู้ใช้ตั้ง + เครือข่าย · auto = เปิดเองเมื่อ cellular / saveData / effectiveType ไม่ใช่ 4g */
export function saverLevel(pref: SaverPref, net: NetInfo | null | undefined): SaverLevel {
  const slow = !!net?.effectiveType && SLOW.has(net.effectiveType);
  if (pref === "off") return "off";
  if (pref === "on") return slow ? "saver3g" : "saver";
  if (!net) return "off";
  const on = net.saveData === true || net.type === "cellular" || (!!net.effectiveType && net.effectiveType !== "4g");
  return !on ? "off" : slow ? "saver3g" : "saver";
}

export interface VideoCaps {
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
}

/** เพดานภาพตามเส้นทาง (ง3: TURN/SFU 360p) + โหมดประหยัด */
export function videoCaps(opts: { relay: boolean; saver: boolean | SaverLevel; premium?: boolean; codec?: string | null }): VideoCaps {
  const level: SaverLevel = opts.saver === true ? "saver" : opts.saver === false ? "off" : opts.saver;
  // VP9/AV1 คมกว่า VP8/H.264 ~30–40% ที่บิตเท่ากัน → เพดานต่ำกว่าได้ที่คุณภาพเท่าเดิม (ไม่เปลืองเน็ตกว่าเดิม)
  const eff = !!opts.codec && /vp9|av1/i.test(opts.codec);
  if (level === "saver3g") return { width: 480, height: 270, frameRate: 15, maxBitrate: 150_000 };
  if (level === "saver") return { width: 640, height: 360, frameRate: 15, maxBitrate: 250_000 };
  if (opts.relay && !opts.premium) return { width: 640, height: 360, frameRate: 24, maxBitrate: eff ? 300_000 : 500_000 };
  return { width: 1280, height: 720, frameRate: 24, maxBitrate: eff ? 600_000 : 800_000 };
}

/** แชร์จอ: ตัวหนังสือคม เฟรมน้อย (5fps ~300 kbps · contentHint detail) */
export const SCREEN_CAPS = { frameRate: 5, maxBitrate: 300_000 } as const;

/** ย่อภาพด้วย scaleResolutionDownBy (ไม่ต้อง renegotiate/ขอกล้องใหม่) · ภาพเล็กกว่าเพดานอยู่แล้ว = 1 */
export function scaleFor(trackHeight: number | undefined, capHeight: number): number {
  if (!trackHeight || trackHeight <= capHeight) return 1;
  return Math.round((trackHeight / capHeight) * 100) / 100;
}

/** ส่งวิดีโอไหม: กล้องเปิด · เน็ตไม่แย่มาก · ไม่ได้อยู่พื้นหลัง/จอดับ (แชร์จอยังส่ง เพราะผู้ใช้มักสลับไปหน้าที่แชร์) */
export function videoActive(o: { paused: boolean; hidden: boolean; screen: boolean }): boolean {
  if (o.paused) return false;
  return o.screen || !o.hidden;
}

/** bytes ที่ใช้ไปตลอดสาย → MB/นาที (1 ตำแหน่ง) · ยังไม่ครบ 10 วิ = null (ตัวเลขแกว่ง) */
export function mbPerMin(bytes: number, ms: number): number | null {
  if (ms < 10_000 || bytes <= 0) return null;
  return Math.round((bytes / 1e6 / (ms / 60_000)) * 10) / 10;
}

/** kbps → MB/นาที */
export const kbpsToMbMin = (kbps: number) => Math.round(((kbps * 60) / 8 / 1000) * 10) / 10;

/**
 * สายผ่าน TURN relay: โหมดประหยัดลดเน็ตที่วิ่งผ่าน relay ได้เท่าไร (MB/นาที ต่อทิศทาง · ประเมินจากเพดาน ไม่ใช่วัด)
 * ปกติผ่าน relay = 360p ~500 kbps + เสียง 32 · ประหยัด = 250 (3g 150) + เสียง 24
 */
export function relaySavingMbMin(level: SaverLevel, video: boolean): number {
  const normal = (video ? videoCaps({ relay: true, saver: "off" }).maxBitrate / 1000 : 0) + AUDIO_KBPS;
  const now = level === "off" ? normal : (video ? videoCaps({ relay: true, saver: level }).maxBitrate / 1000 : 0) + AUDIO_SAVER_KBPS;
  return kbpsToMbMin(Math.max(0, normal - now));
}

/** Opus: FEC + DTX + บิตเรต · mono สำหรับเสียงพูด (แก้เฉพาะบรรทัด fmtp ของ opus ไม่แตะส่วนอื่น) */
export function tuneOpus(sdp: string, kbps = AUDIO_KBPS, stereo = false): string {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  if (!pt) return sdp;
  const want: Record<string, string> = {
    useinbandfec: "1",
    usedtx: "1",
    maxaveragebitrate: String(kbps * 1000),
    stereo: stereo ? "1" : "0",
    "sprop-stereo": stereo ? "1" : "0",
  };
  const re = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  const m = sdp.match(re);
  if (!m) return sdp.replace(new RegExp(`(a=rtpmap:${pt} opus/48000[^\\r\\n]*)`, "i"), `$1\r\na=fmtp:${pt} ${fmtp({}, want)}`);
  const cur: Record<string, string> = {};
  for (const kv of m[1].split(";")) {
    const [k, v] = kv.trim().split("=");
    if (k) cur[k] = v ?? "";
  }
  return sdp.replace(re, `a=fmtp:${pt} ${fmtp(cur, want)}`);
}
function fmtp(cur: Record<string, string>, want: Record<string, string>) {
  return Object.entries({ ...cur, ...want })
    .map(([k, v]) => `${k}=${v}`)
    .join(";");
}

export function rate(rttMs: number | null, lossPct: number, outKbps: number | null): Quality {
  if (lossPct >= 10 || (rttMs ?? 0) >= 600 || (outKbps !== null && outKbps < 80)) return "weak";
  if (lossPct >= 3 || (rttMs ?? 0) >= 300 || (outKbps !== null && outKbps < 300)) return "fair";
  return "good";
}

/**
 * ภาพปิดชั่วคราวเมื่อเน็ตแย่มาก (เหลือเสียง) แล้วเปิดคืนเองเมื่อดีขึ้น
 * weak ต่อเนื่อง ≥ 3 รอบ (≈6 วิ) = ปิด · good/fair ต่อเนื่อง ≥ 5 รอบ (≈10 วิ) = เปิดคืน
 */
export function createVideoGuard() {
  let weak = 0;
  let ok = 0;
  let paused = false;
  return (q: Quality): boolean => {
    if (q === "weak") {
      weak++;
      ok = 0;
    } else {
      ok++;
      weak = 0;
    }
    if (!paused && weak >= 3) paused = true;
    if (paused && ok >= 5) paused = false;
    return paused;
  };
}

// ───── #call-data-saver-2 (คำนวณในเครื่องทั้งหมด) ─────

/** ภาพนิ่ง + ไม่มีใครพูด ต่อเนื่องนานเท่านี้ → ลดเหลือ 5fps */
export const IDLE_AFTER_MS = 20_000;
export const IDLE_FPS = 5;
/** ต่างกันเฉลี่ยต่อพิกเซล (0–255) ต่ำกว่านี้ = ภาพนิ่ง (กล้องจริงมี noise ~1–3) */
export const MOTION_STILL = 4;
/** ระดับเสียง (getStats audioLevel 0–1) สูงกว่านี้ = มีคนพูด */
export const TALK_LEVEL = 0.02;

/** ความต่างเฉลี่ยของภาพย่อ 2 เฟรม (ค่าเทา/RGBA ขนาดเท่ากัน) · ไม่มีเฟรมก่อน = ถือว่าขยับ */
export function motionScore(prev: ArrayLike<number> | null, cur: ArrayLike<number>): number {
  if (!prev || prev.length !== cur.length || !cur.length) return 255;
  let sum = 0;
  for (let i = 0; i < cur.length; i++) sum += Math.abs(cur[i] - prev[i]);
  return sum / cur.length;
}

/**
 * ภาพนิ่ง+เงียบ → idle (5fps) · ขยับหรือพูดเมื่อไร = กลับทันที
 * motion = null (วัดไม่ได้ เช่นยังไม่มีภาพ) = ไม่ลด
 */
export function createIdleGuard(afterMs = IDLE_AFTER_MS) {
  let since: number | null = null;
  return (s: { motion: number | null; talking: boolean; now: number }): boolean => {
    const quiet = s.motion !== null && s.motion < MOTION_STILL && !s.talking;
    if (!quiet) {
      since = null;
      return false;
    }
    if (since === null) since = s.now;
    return s.now - since >= afterMs;
  };
}

/** เพดาน MB/นาที (ส่ง+รับ) ถ้าเปิดประหยัด */
export function saverCapMbMin(video: boolean): number {
  const kbps = (video ? videoCaps({ relay: false, saver: "saver" }).maxBitrate / 1000 : 0) + AUDIO_SAVER_KBPS;
  return Math.round(((kbps * 2 * 60) / 8 / 1000) * 100) / 100;
}

/**
 * สรุปท้ายสาย: "สายนี้ใช้ X MB · เปิดประหยัดจะเหลือ ~Y MB"
 * - สั้นกว่า 30 วิ / ใช้ไม่ถึง 0.5 MB = ไม่โชว์
 * - เปิดประหยัดอยู่แล้ว = บอกแค่ X · ประหยัดได้ไม่ถึง 20% = ไม่ชวน
 */
export function callSummary(o: { bytes: number; ms: number; video: boolean; saving: boolean }): { mb: number; saverMb: number | null } | null {
  const mb = Math.round((o.bytes / 1e6) * 10) / 10;
  if (o.ms < 30_000 || mb < 0.5) return null;
  if (o.saving) return { mb, saverMb: null };
  const est = Math.round(saverCapMbMin(o.video) * (o.ms / 60_000) * 10) / 10;
  return { mb, saverMb: est < mb * 0.8 ? Math.max(0.1, est) : null };
}
