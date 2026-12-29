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
/** #stt-spoken-lang: ถอดใหม่เป็นภาษาอื่นได้กี่ครั้งต่อคลิป */
export const STT_REDO_MAX = 3;
export const sttNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_NEURONS_PER_MIN * 100) / 100;

/** โมเดลแม่นกว่า (ไทยดีขึ้นมาก) + บอกภาษาได้ · ใช้กับคุยเสียงกับผู้ช่วย AI (#kool-smarter) · ~$0.000513/นาที ≈ 47 neurons/นาที (ยังอยู่ในโควตาฟรีเดิม) */
export const STT_MODEL_TURBO = "@cf/openai/whisper-large-v3-turbo";
export const STT_TURBO_NEURONS_PER_MIN = 47;
export const sttTurboNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_TURBO_NEURONS_PER_MIN * 100) / 100;
/** ภาษาแอป → รหัส whisper (ใช้เป็นภาษาของเสียงตรง ๆ) */
export const WHISPER_LANG: Record<string, string> = { th: "th", en: "en", "zh-Hans": "zh", zh: "zh", ko: "ko", lo: "lo", vi: "vi" };

/* ─── #chat-pr-sweep (จาก PR #71 ai-chat-quality): กรองข้อความที่ whisper แต่งเอง + ลองซ้ำเมื่อ error ชั่วคราว ─── */
export type WhisperSegment = { text?: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number };
export type WhisperOut = { text?: string; segments?: WhisperSegment[]; transcription_info?: { duration?: number; duration_after_vad?: number } };

/** วลีที่ whisper แต่งเองเมื่อได้ยินแต่เสียงเงียบ/รบกวน (จากคำบรรยายวิดีโอที่ใช้ฝึก) — เทียบทั้งข้อความ */
const HALLUCINATION_RE = [
  /^(thank(s| you)( so much)?( for (watching|listening))?|please (like and )?subscribe|bye|you)$/i,
  /(subtitles?|captions?) (by|from)|amara org|transcribed by|copyright/i,
  /^(ขอบคุณ(ครับ|ค่ะ)?( ที่รับชม| ที่ติดตาม| สำหรับการรับชม)?|ซับไทย.*|คำบรรยาย.*|ติดตามช่อง.*|กดไลค์.*|กดติดตาม.*)$/,
  /^(ຂອບໃຈ( ທີ່ຕິດຕາມ| ທີ່ຮັບຊົມ)?)$/,
  /^(谢谢( 观看| 收看| 大家)?|字幕.*|请不吝点赞.*|订阅.*|明镜.*)$/,
  /^(감사합니다|시청해 ?주셔서 감사합니다|구독.*|MBC.*|자막.*)$/,
  /^(cảm ơn( các bạn)?( đã xem)?|hãy (like|đăng ký|subscribe).*|phụ đề.*)$/i,
];
const bare = (s: string) => s.replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
export const isHallucinationPhrase = (s: string) => HALLUCINATION_RE.some((re) => re.test(bare(s)));

/** กรองผลถอด: เงียบหลัง VAD = ว่าง · segment ไม่ใช่เสียงพูด/วนซ้ำ = ตัด · วลีแต่งเองตอนความมั่นใจต่ำ = ว่าง (พูดชัด ๆ "ขอบคุณครับ" = เก็บ) */
export function cleanWhisper(out: WhisperOut): string {
  const info = out.transcription_info;
  if (info && typeof info.duration_after_vad === "number" && info.duration_after_vad <= 0.2) return "";
  let text = out.text ?? "";
  let weak = true; // ไม่มีข้อมูล segment = ถือว่าความมั่นใจต่ำ
  if (Array.isArray(out.segments) && out.segments.length) {
    const keep = out.segments.filter((s) => {
      const noSpeech = (s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.7;
      const looping = (s.compression_ratio ?? 0) > 2.4;
      return !noSpeech && !looping && (s.avg_logprob ?? 0) >= -1.5;
    });
    text = keep.map((s) => s.text ?? "").join("");
    weak = keep.some((s) => (s.no_speech_prob ?? 0) > 0.2 || (s.avg_logprob ?? 0) < -0.5);
  }
  text = text.replace(/\s+/g, " ").trim();
  if (!bare(text)) return "";
  if ((weak || (info?.duration_after_vad ?? 9) < 1) && isHallucinationPhrase(text)) return "";
  return text;
}

/** error ของ Workers AI ที่ลองซ้ำได้ (คิวเต็ม/หมดเวลา/5xx) */
export const isBusyAiError = (e: unknown) => /\b(429|500|502|503|504)\b|capacity|rate limit|too many|overloaded|timeout|timed out|network/i.test(String((e as Error)?.message ?? e));

function b64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** opts.prompt = คำศัพท์ช่วยถอดเสียง (#stt-correct · initial_prompt ของ whisper-large-v3-turbo) ใช้เมื่อรู้ภาษาเท่านั้น
 * strict (#stt-spoken-lang) = ผลถูกเก็บถาวร → ตัวที่ระบุภาษาได้ล้ม = error ให้กดใหม่ (ไม่ตกไปตัวเดิมที่เดาภาษาเอง) */
export async function runWhisper(env: Env, audio: ArrayBuffer, opts: { lang?: string; prompt?: string; strict?: boolean } = {}): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[stt] ${audio.byteLength} bytes${opts.lang && WHISPER_LANG[opts.lang] ? ` lang=${WHISPER_LANG[opts.lang]}` : ""}${opts.prompt ? ` vocab=${opts.prompt.split(", ").length}` : ""}`;
  }
  const run = env.AI.run.bind(env.AI) as (m: string, i: unknown) => Promise<unknown>;
  const lang = opts.lang ? WHISPER_LANG[opts.lang] : undefined;
  if (lang) {
    // ภาษาของแอปใช้เป็นภาษาเสียง (กันไทยถูกถอดเป็นเวียดนาม เช่น "สบายดีไหม" → "Bà bà đi") · ล้ม = ตกไปตัวเดิม
    // error ชั่วคราว = ลองซ้ำ 1 ครั้งก่อนตก · ผลผ่าน cleanWhisper (ตัดข้อความที่โมเดลแต่งเองตอนเงียบ · #chat-pr-sweep จาก #71)
    const input = { audio: b64(new Uint8Array(audio)), task: "transcribe", language: lang, vad_filter: true, ...(opts.prompt ? { initial_prompt: opts.prompt.slice(0, 600) } : {}) };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = (await run(STT_MODEL_TURBO, input)) as WhisperOut;
        if (typeof r?.text === "string") return cleanWhisper(r);
        break;
      } catch (e) {
        if (attempt > 0 || !isBusyAiError(e)) break;
        await new Promise((ok) => setTimeout(ok, 400));
      }
    }
    if (opts.strict) throw new Error("ai_failed");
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
