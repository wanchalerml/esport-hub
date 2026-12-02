/** ส่วนคำนวณล้วน ๆ ของ #esport-call-quality (ไม่ใช้ DOM — ทดสอบใน workerd ได้) */
export type Quality = "good" | "fair" | "weak";

export const AUDIO_KBPS = 32; // เสียงพูด (ประหยัดเน็ต 24)
export const AUDIO_SAVER_KBPS = 24;

/** เพดานภาพตามเส้นทาง (ง3: TURN/SFU 360p) */
export function videoCaps(opts: { relay: boolean; saver: boolean; premium?: boolean; codec?: string | null }) {
  // VP9/AV1 คมกว่า VP8/H.264 ~30–40% ที่บิตเท่ากัน → เพดานต่ำกว่าได้ที่คุณภาพเท่าเดิม (ไม่เปลืองเน็ตกว่าเดิม)
  const eff = !!opts.codec && /vp9|av1/i.test(opts.codec);
  if (opts.saver) return { width: 640, height: 360, frameRate: 20, maxBitrate: 300_000 };
  if (opts.relay && !opts.premium) return { width: 640, height: 360, frameRate: 24, maxBitrate: eff ? 300_000 : 500_000 };
  return { width: 1280, height: 720, frameRate: 30, maxBitrate: eff ? 1_000_000 : 1_500_000 };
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
