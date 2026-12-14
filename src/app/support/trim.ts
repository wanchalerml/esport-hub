"use client";
/** #kool-voice-short2 1: ตัดความเงียบ/เสียงสะท้อนหัวคลิปพูดแทรกก่อนถอดเสียง (ในเครื่อง · ไม่เก็บเสียง) */
import { downsample, encodeWav, leadTrimMs } from "@/lib/say";

/** คืนคลิป WAV 16 kHz ที่ตัดหัวแล้ว · ไม่ต้องตัด/ถอดรหัสไม่ได้ = null (ใช้คลิปเดิม) */
export async function trimLead(ac: AudioContext, blob: Blob, triggerMs: number): Promise<{ blob: Blob; ms: number; cut: number } | null> {
  const cut = leadTrimMs(triggerMs);
  if (!cut) return null;
  try {
    const buf = await ac.decodeAudioData(await blob.arrayBuffer());
    const start = Math.floor((cut / 1000) * buf.sampleRate);
    if (start >= buf.length - buf.sampleRate * 0.3) return null; // เหลือไม่ถึง 0.3 วิ = ไม่ตัด
    const pcm = downsample(buf.getChannelData(0).subarray(start), buf.sampleRate);
    const wav = encodeWav(pcm);
    return { blob: new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" }), ms: (pcm.length / 16000) * 1000, cut };
  } catch {
    return null;
  }
}
