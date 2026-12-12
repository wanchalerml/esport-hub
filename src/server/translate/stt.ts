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

/** โมเดลแม่นกว่า (ไทยดีขึ้นมาก) + บอกภาษาได้ · ใช้กับคุยเสียงกับผู้ช่วย AI (#kool-smarter) · ~$0.000513/นาที ≈ 47 neurons/นาที (ยังอยู่ในโควตาฟรีเดิม) */
export const STT_MODEL_TURBO = "@cf/openai/whisper-large-v3-turbo";
export const STT_TURBO_NEURONS_PER_MIN = 47;
export const sttTurboNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_TURBO_NEURONS_PER_MIN * 100) / 100;
/** ภาษาแอป → รหัส whisper (ใช้เป็นภาษาของเสียงตรง ๆ) */
export const WHISPER_LANG: Record<string, string> = { th: "th", en: "en", "zh-Hans": "zh", zh: "zh", ko: "ko", lo: "lo", vi: "vi" };

function b64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** opts.prompt = คำศัพท์ช่วยถอดเสียง (#stt-correct · initial_prompt ของ whisper-large-v3-turbo) ใช้เมื่อรู้ภาษาเท่านั้น */
export async function runWhisper(env: Env, audio: ArrayBuffer, opts: { lang?: string; prompt?: string } = {}): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[stt] ${audio.byteLength} bytes${opts.lang && WHISPER_LANG[opts.lang] ? ` lang=${WHISPER_LANG[opts.lang]}` : ""}${opts.prompt ? ` vocab=${opts.prompt.split(", ").length}` : ""}`;
  }
  const run = env.AI.run.bind(env.AI) as (m: string, i: unknown) => Promise<unknown>;
  const lang = opts.lang ? WHISPER_LANG[opts.lang] : undefined;
  if (lang) {
    // ภาษาของแอปใช้เป็นภาษาเสียง (กันไทยถูกถอดเป็นเวียดนาม เช่น "สบายดีไหม" → "Bà bà đi") · ล้ม = ตกไปตัวเดิม
    try {
      const r = (await run(STT_MODEL_TURBO, { audio: b64(new Uint8Array(audio)), task: "transcribe", language: lang, vad_filter: true, ...(opts.prompt ? { initial_prompt: opts.prompt.slice(0, 600) } : {}) })) as { text?: string };
      if (typeof r?.text === "string") return r.text;
    } catch {
      /* ตกไปตัวเดิม */
    }
  }
  const r = (await run(STT_MODEL, { audio: [...new Uint8Array(audio)] })) as { text?: string };
  if (typeof r?.text !== "string") throw new Error("ai_failed");
  return r.text;
}

/** #stt-correct-alert: ประเมินโมเดลฟรีบน Workers AI ทีละตัว (ไม่มีตกไปตัวอื่น) · ไม่ใช้ในการถอดจริง */
export const STT_EVAL_CANDIDATES = [
  { id: "turbo-vocab", model: STT_MODEL_TURBO, lang: true, vocab: true }, // ตัวที่ใช้อยู่
  { id: "turbo", model: STT_MODEL_TURBO, lang: true, vocab: false },
  { id: "whisper", model: STT_MODEL, lang: false, vocab: false },
] as const;
export async function runWhisperCandidate(env: Env, c: (typeof STT_EVAL_CANDIDATES)[number], audio: ArrayBuffer, lang: string, prompt?: string): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[stt:${c.id}] ${audio.byteLength}`;
  }
  const run = env.AI.run.bind(env.AI) as (m: string, i: unknown) => Promise<unknown>;
  const l = WHISPER_LANG[lang];
  const input = c.model === STT_MODEL ? { audio: [...new Uint8Array(audio)] } : { audio: b64(new Uint8Array(audio)), task: "transcribe", vad_filter: true, ...(c.lang && l ? { language: l } : {}), ...(c.vocab && prompt ? { initial_prompt: prompt.slice(0, 600) } : {}) };
  const r = (await run(c.model, input)) as { text?: string };
  if (typeof r?.text !== "string") throw new Error("ai_failed");
  return r.text;
}
