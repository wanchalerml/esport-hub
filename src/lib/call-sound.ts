/**
 * #call-no-sound (issue #290): ต่อติดแต่ไม่ได้ยิน — แยกสาเหตุจากตัวเลขของ getStats (ไม่แตะเสียง/เนื้อหา)
 * รหัส (area call): ท้ายรหัส = ทางเสียงออก ear|spk|bt|wire|auto (auto = เครื่องไม่บอก)
 * - no_audio_5s:<out>       ไม่มีแพ็กเก็ตเสียงเข้าเลยใน 5 วิ (เน็ต/เส้นทาง/อีกฝั่งไม่ส่ง)
 * - player_stopped:<out>    ตัวเล่นหยุดและสั่งเล่นไม่ได้ (ขึ้นปุ่มเปิดเสียงแล้ว)
 * - no_playout:<out>        มีแพ็กเก็ต แต่เครื่องไม่ดึงเสียงไปเล่น (ทางเสียงของเครื่อง)
 * - info:peer_quiet:<out>   เล่นปกติแต่เสียงที่มาถึงเงียบ (ไมค์อีกฝั่ง หรือไม่มีใครพูด)
 * - info:sound_ok:<out>     มีเสียงเข้าและถูกเล่น → ไม่ได้ยิน = ดูทางออก/ระดับเสียงเครื่อง
 * - mic_ended · mic_muted · info:mic_zero   ไมค์ของเครื่องนี้เอง
 * ขึ้นต้น info: = ยอดรวมต่อวันเท่านั้น ไม่มีตัวผู้ใช้/เวลา ไม่เข้าตัวเตือน (recordInfo ใน client-errors.ts)
 */
import type { OutKind } from "./audio-choice";

export interface SoundStats {
  packets: number;
  /** วินาทีของเสียงที่เครื่องดึงไปเล่นแล้ว · null = เบราว์เซอร์ไม่บอก */
  played: number | null;
  energy: number | null;
  micEnergy: number | null;
  micTime: number | null;
}
type Row = { type: string; kind?: string; packetsReceived?: number; totalSamplesDuration?: number; totalAudioEnergy?: number };
const add = (a: number | null, b: number | undefined) => (b === undefined ? a : (a ?? 0) + b);

export function readSound(report: { forEach: (f: (x: Row) => void) => void }): SoundStats {
  const s: SoundStats = { packets: 0, played: null, energy: null, micEnergy: null, micTime: null };
  report.forEach((x) => {
    if (x.kind !== "audio") return;
    if (x.type === "inbound-rtp") {
      s.packets += x.packetsReceived ?? 0;
      s.played = add(s.played, x.totalSamplesDuration);
      s.energy = add(s.energy, x.totalAudioEnergy);
    } else if (x.type === "media-source") {
      s.micEnergy = add(s.micEnergy, x.totalAudioEnergy);
      s.micTime = add(s.micTime, x.totalSamplesDuration);
    }
  });
  return s;
}

/** ต่ำกว่านี้ตลอดช่วงแรก = เงียบ (≈ −60 dBFS · เสียงพูดปกติสูงกว่า ~10 เท่า) */
export const QUIET = 0.001;
const level = (e: number | null, t: number | null) => (e === null || !t ? null : Math.sqrt(e / t));

export const outTag = (k: OutKind | null | undefined) => (k === "earpiece" ? "ear" : k === "speaker" ? "spk" : k === "bluetooth" ? "bt" : k === "wired" ? "wire" : "auto");

/** a = ตอน 5 วิ · b = ตอน 8 วิ · playing = ตัวเล่นเล่นอยู่ */
export function soundCode(a: SoundStats, b: SoundStats, playing: boolean, out: OutKind | null | undefined): string {
  const o = outTag(out);
  if (!b.packets) return `no_audio_5s:${o}`;
  if (!playing) return `player_stopped:${o}`;
  if (a.played !== null && b.played !== null && b.played - a.played < 0.1) return `no_playout:${o}`;
  const l = level(b.energy, b.played);
  return l !== null && l < QUIET ? `info:peer_quiet:${o}` : `info:sound_ok:${o}`;
}

/** ไมค์ฝั่งเรา · ปิดไมค์เอง = ไม่ใช่ปัญหา */
export function micCode(t: { readyState: string; muted: boolean; enabled: boolean } | undefined, s: SoundStats): string | null {
  if (!t || t.readyState === "ended") return "mic_ended";
  if (t.muted) return "mic_muted";
  if (!t.enabled) return null;
  const l = level(s.micEnergy, s.micTime);
  return l !== null && l < QUIET / 10 ? "info:mic_zero" : null;
}
