/**
 * ถอดเสียงเป็นข้อความ (#esport-voice-transcribe-on) — Workers AI whisper (ในเครือข่าย Cloudflare · ไม่ส่งเสียงออกนอก Cloudflare)
 * โมเดล: @cf/openai/whisper (หลายภาษา รวมไทย/ลาว) — whisper-tiny-en ถูกกว่าแต่ได้แค่อังกฤษ
 * ค่าใช้จ่าย (ประมาณการจากราคาประกาศ ~$0.00045/นาทีเสียง ÷ $0.011/1,000 neurons ≈ 41 neurons/นาที) → ตัวนับจริงดูใน /admin
 * เพดาน: ถอดเสียงใช้ได้ ≤ 40% ของ 10,000 neurons/วัน (≈ 97 นาทีเสียง/วันทั้งระบบ) · ≤ 10 นาที/คน/วัน · เกิน = แจ้งสุภาพ เสียงยังเล่นได้
 */
import type { Env } from "../env";

export const STT_MODEL = "@cf/openai/whisper";
export const STT_NEURONS_PER_MIN = 41;
export const STT_SHARE = 0.4;
export const STT_USER_SECONDS = 10 * 60;
export const sttNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_NEURONS_PER_MIN * 100) / 100;

export async function runWhisper(env: Env, audio: ArrayBuffer): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[stt] ${audio.byteLength} bytes`;
  }
  const r = (await env.AI.run(STT_MODEL as Parameters<NonNullable<Env["AI"]>["run"]>[0], { audio: [...new Uint8Array(audio)] } as never)) as { text?: string };
  if (typeof r?.text !== "string") throw new Error("ai_failed");
  return r.text;
}
