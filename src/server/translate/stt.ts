/**
 * ถอดเสียงเป็นข้อความ — โมดูลกลางตัวเดียว (#stt-accuracy · superapp-65) ใช้ทั้งข้อความเสียงในแชท + ผู้ช่วย AI
 * Workers AI เท่านั้น (ในเครือข่าย Cloudflare · ไม่ส่งเสียงออกนอก Cloudflare · ไม่เก็บไฟล์เพิ่ม) · ห้ามบริการเสียเงินอื่น
 *
 * แบบที่วัดบนชุดเดียวกัน (eval/stt · docs/stt-accuracy.md):
 *   legacy = @cf/openai/whisper ไม่บอกภาษา (ข้อความเสียงเดิม)
 *   turbo  = whisper-large-v3-turbo + ภาษา + vad_filter (ผู้ช่วย AI เดิม #94)
 *   free   = turbo + คำใบ้ (คำแอป + ชื่อคนในห้อง + ข้อความล่าสุด) + กรองข้อความแต่งเอง
 *   +เกลา  = free แล้วให้ Workers AI ตัวเล็กแก้เฉพาะคำสะกดผิด · ไม่มั่นใจ/เปลี่ยนมาก = คงคำเดิม · เก็บคำดิบคู่เสมอ
 *
 * ไฟล์นี้ต้องรันได้ทั้งบน Worker และ node --experimental-strip-types (ชุดวัดผล) → import แบบ type เท่านั้น · ไม่มี enum/parameter property
 * ค่าใช้จ่าย (ราคาประกาศ ÷ $0.011/1,000 neurons): whisper 41 · turbo 46.63 neurons/นาทีเสียง · เกลา คิดตาม token
 * เพดานเดิม: ถอดเสียง ≤ 40% ของ 10,000 neurons/วัน · ≤ 10 นาที/คน/วัน
 */
import type { Env } from "../env";

export const STT_MODEL = "@cf/openai/whisper";
export const STT_NEURONS_PER_MIN = 41;
export const STT_SHARE = 0.4;
export const STT_USER_SECONDS = 10 * 60;
export const sttNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_NEURONS_PER_MIN * 100) / 100;

/** โมเดลแม่นกว่า (ไทยดีขึ้นมาก) + บอกภาษาได้ · ~$0.000513/นาที ≈ 46.63 neurons/นาที */
export const STT_MODEL_TURBO = "@cf/openai/whisper-large-v3-turbo";
export const STT_TURBO_NEURONS_PER_MIN = 46.63;
export const sttTurboNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_TURBO_NEURONS_PER_MIN * 100) / 100;

/** ตัวเกลาคำถอด: Workers AI ตัวเล็ก หลายภาษา (ไทย/ลาว/เวียดนาม) · ราคา $0.051/M token เข้า · $0.335/M token ออก */
export const REFINE_MODEL = "@cf/qwen/qwen3-30b-a3b-fp8";
export const REFINE_NEURONS_PER_M_IN = 4625;
export const REFINE_NEURONS_PER_M_OUT = 30475;

/** ภาษาแอป → รหัส whisper (ไม่รู้จัก = ไม่บอกภาษา) · ห้ามให้โมเดลเดาภาษาเองเมื่อรู้ (คลิปสั้นเคยเดาไทยเป็นเวียดนาม) */
export const WHISPER_LANG: Record<string, string> = { th: "th", en: "en", "zh-Hans": "zh", zh: "zh", ko: "ko", lo: "lo", vi: "vi" };

/** คำแอป (คำสาธารณะเท่านั้น · repo สาธารณะ) — ช่วยสะกดชื่อแอป/คำที่ใช้บ่อย · ใส่เฉพาะเมื่อรู้ภาษา */
export const VOCAB: Record<string, string> = {
  th: "AaiixZ Arena, RRevX, แชท, ห้อง, กลุ่ม, เซิร์ฟเวอร์, ข้อความเสียง, สติกเกอร์, เพื่อน, เกม, โทร, วิดีโอคอล, เรียกรถ, ส่งของ",
  lo: "AaiixZ Arena, RRevX, ແຊັດ, ຫ້ອງ, ກຸ່ມ, ຂໍ້ຄວາມສຽງ, ສະຕິກເກີ, ໝູ່, ເກມ, ໂທ, ວິດີໂອ, ເອີ້ນລົດ, ສົ່ງເຄື່ອງ, ວຽງຈັນ",
  vi: "AaiixZ Arena, RRevX, trò chuyện, phòng, nhóm, máy chủ, tin nhắn thoại, nhãn dán, bạn bè, trò chơi, gọi, gọi xe, giao hàng",
  en: "AaiixZ Arena, RRevX, chat, room, group, server, voice message, sticker, friends, game, call, ride, delivery",
  zh: "AaiixZ Arena, RRevX, 聊天, 房间, 群组, 服务器, 语音消息, 表情, 好友, 游戏, 通话",
  ko: "AaiixZ Arena, RRevX, 채팅, 방, 그룹, 서버, 음성 메시지, 스티커, 친구, 게임, 통화",
};

export type SttHints = { names?: string[]; recent?: string[] };
export type SttVariant = "legacy" | "turbo" | "free";
export type SttOptions = { lang?: string | null; hints?: SttHints; variant?: SttVariant; refine?: boolean };
export type SttResult = {
  /** ข้อความที่แสดง (เกลาแล้วถ้าผ่านเกณฑ์) */
  text: string;
  /** คำถอดดิบจาก whisper (เก็บคู่เสมอ · ผู้ใช้กดดูได้) */
  raw: string;
  refined: boolean;
  /** ผลของตัวเกลา (accepted / not_sure / too_many_changes / …) ไว้ดูในชุดวัดผล */
  refineNote?: string;
  neurons: number;
};
/** ตัวเรียกโมเดล: Worker = env.AI.run · ชุดวัดผล = REST API */
export type AiRun = (model: string, input: Record<string, unknown>) => Promise<unknown>;

const PROMPT_MAX = 400; // initial_prompt ของ whisper ≤ 224 token → ตัดเป็นตัวอักษร (เก็บท้ายไว้ = ข้อความล่าสุด)
const bare = (s: string) => s.replace(/[\p{P}\p{S}\s]+/gu, " ").trim();

/** คำใบ้: คำแอป + ชื่อคนในห้อง + ข้อความล่าสุด ≤ 3 (ใช้ตอนถอดเท่านั้น ไม่เก็บเพิ่ม) */
export function buildPrompt(language: string | undefined, hints: SttHints = {}): string | undefined {
  if (!language) return undefined;
  const names = [...new Set((hints.names ?? []).map((n) => n.trim()).filter(Boolean))].slice(0, 20);
  const recent = (hints.recent ?? []).map((r) => r.replace(/\s+/g, " ").trim()).filter(Boolean).slice(-3);
  const parts = [VOCAB[language], names.join(", "), recent.join(" ")].filter(Boolean);
  if (!parts.length) return undefined;
  const s = parts.join(". ");
  return s.length > PROMPT_MAX ? s.slice(s.length - PROMPT_MAX) : s;
}

/** โมเดลพ่นคำใบ้ออกมาเองตอนเงียบ → ผลที่เป็นคำใบ้ล้วน ≥ 3 คำ = ว่าง */
export function isPromptEcho(text: string, prompt?: string): boolean {
  if (!prompt) return false;
  const words = new Set(bare(prompt).toLowerCase().split(" "));
  const got = bare(text).toLowerCase().split(" ").filter(Boolean);
  return got.length >= 3 && got.every((w) => words.has(w));
}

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
export const isHallucinationPhrase = (s: string) => HALLUCINATION_RE.some((re) => re.test(bare(s)));

export type WhisperSegment = { text?: string; no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number };
export type WhisperOut = { text?: string; segments?: WhisperSegment[]; transcription_info?: { duration?: number; duration_after_vad?: number } };

/** กรองผลถอด: เงียบหลัง VAD = ว่าง · segment ไม่ใช่เสียงพูด/วนซ้ำ = ตัด · วลีแต่งเองตอนความมั่นใจต่ำ = ว่าง */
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

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** ระยะแก้ไขระดับตัวอักษร (ใช้ทั้งเกณฑ์เกลาและชุดวัดผล) */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}
const squash = (s: string) => bare(s).toLowerCase().replace(/\s+/g, "");

/** อักษรหลักของแต่ละภาษา (กันตัวเกลาเปลี่ยนภาษา/แปล) */
const SCRIPT: Record<string, RegExp> = { th: /\p{Script=Thai}/u, lo: /\p{Script=Lao}/u, vi: /\p{Script=Latin}/u, en: /\p{Script=Latin}/u };
function scriptShare(s: string, lang: string): number {
  const re = SCRIPT[lang];
  if (!re) return 1;
  const letters = [...s].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return 1;
  return letters.filter((c) => re.test(c)).length / letters.length;
}

const LANG_NAME: Record<string, string> = { th: "Thai", lo: "Lao", vi: "Vietnamese", en: "English", zh: "Chinese", ko: "Korean" };

/** เกณฑ์รับคำเกลา: ตัวเกลาบอกว่ามั่นใจ · เปลี่ยน ≤ 25% ของตัวอักษร · ยาวใกล้เดิม · อักษรภาษาเดิม — คืนเหตุผลที่ไม่รับ (null = รับ) */
export function acceptRefine(raw: string, fixed: string, language: string, sure: boolean): string | null {
  if (!sure) return "not_sure";
  const a = squash(raw);
  const b = squash(fixed);
  if (!b) return "empty";
  if (a === b) return "same";
  const ratio = b.length / Math.max(1, a.length);
  if (ratio < 0.8 || ratio > 1.25) return "length";
  if (editDistance(a, b) / Math.max(1, a.length) > 0.25) return "too_many_changes";
  if (scriptShare(fixed, language) < scriptShare(raw, language) - 0.1) return "script";
  return null;
}

/**
 * เกลาคำถอดด้วย Workers AI ตัวเล็ก: แก้เฉพาะคำที่ฟังผิด/สะกดผิด/ตัวเลขไม่เข้าบริบท · ห้ามแปล ห้ามเติม ห้ามเปลี่ยนความหมาย
 * คืนคำเกลาเมื่อผ่านเกณฑ์ (acceptRefine) เท่านั้น · error = คงคำเดิม (ไม่ทำให้การถอดล้ม)
 */
export async function refineTranscript(run: AiRun, raw: string, language: string, hints: SttHints = {}): Promise<{ text: string | null; note: string; neurons: number }> {
  const lang = LANG_NAME[language] ?? language;
  const system =
    `You fix speech-to-text errors in ${lang}. Fix only words that were clearly misheard or misspelled (use the context words and names when they match the sound), and digits that make no sense. ` +
    `Never translate, never add or remove information, never change the meaning, keep the same language and wording. If you are not sure, return the text unchanged with "sure": false. ` +
    `Reply with JSON only: {"text": "...", "sure": true|false}`;
  const user = `Context words (may not appear): ${buildPrompt(language, hints) ?? ""}\nTranscript: ${raw}\n/no_think`;
  try {
    const r = (await run(REFINE_MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: 400, temperature: 0 })) as {
      response?: unknown;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const neurons = ((r?.usage?.prompt_tokens ?? 0) * REFINE_NEURONS_PER_M_IN + (r?.usage?.completion_tokens ?? 0) * REFINE_NEURONS_PER_M_OUT) / 1e6;
    const body = typeof r?.response === "string" ? r.response : r?.response && typeof r.response === "object" ? JSON.stringify(r.response) : (r?.choices?.[0]?.message?.content ?? "");
    const json = body.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
    if (!json) return { text: null, note: "bad_output", neurons };
    const out = JSON.parse(json) as { text?: unknown; sure?: unknown };
    if (typeof out.text !== "string") return { text: null, note: "bad_output", neurons };
    const why = acceptRefine(raw, out.text, language, out.sure === true);
    return why ? { text: null, note: why, neurons } : { text: out.text.trim(), note: "accepted", neurons };
  } catch (e) {
    return { text: null, note: `error:${String((e as Error)?.message ?? e).slice(0, 80)}`, neurons: 0 };
  }
}

/** ถอดเสียง 1 คลิป (โมดูลกลาง) · durSec ใช้คิดค่าใช้จ่าย · error ของโมเดลถอดเสียง = โยนต่อ (ผู้เรียกแจ้งผู้ใช้) */
export async function transcribe(run: AiRun, audio: Uint8Array, durSec: number, opts: SttOptions = {}): Promise<SttResult> {
  const variant = opts.variant ?? "free";
  const language = opts.lang ? WHISPER_LANG[opts.lang] : undefined;
  if (variant === "legacy" || (variant === "turbo" && !language)) {
    const r = (await run(STT_MODEL, { audio: [...audio] })) as { text?: string };
    if (typeof r?.text !== "string") throw new Error("ai_failed");
    const text = r.text.trim();
    return { text, raw: text, refined: false, neurons: sttNeurons(durSec) };
  }
  // turbo = แบบผู้ช่วย AI เดิม (#94: ภาษา + vad_filter) · free = + คำใบ้ + ไม่ต่อบริบทข้าม segment + กรองข้อความแต่งเอง
  const input: Record<string, unknown> = { audio: toBase64(audio), task: "transcribe", vad_filter: true, ...(language ? { language } : {}) };
  let prompt: string | undefined;
  if (variant === "free") {
    prompt = buildPrompt(language, opts.hints);
    Object.assign(input, { condition_on_previous_text: false }, prompt ? { initial_prompt: prompt } : {});
  }
  const out = (await run(STT_MODEL_TURBO, input)) as WhisperOut;
  if (typeof out?.text !== "string") throw new Error("ai_failed");
  let raw = variant === "free" ? cleanWhisper(out) : out.text.trim();
  if (variant === "free" && isPromptEcho(raw, prompt)) raw = "";
  let neurons = sttTurboNeurons(durSec);
  if (!opts.refine || !raw || !language) return { text: raw, raw, refined: false, neurons };
  const fix = await refineTranscript(run, raw, language, opts.hints);
  neurons += fix.neurons;
  return fix.text ? { text: fix.text, raw, refined: true, refineNote: fix.note, neurons } : { text: raw, raw, refined: false, refineNote: fix.note, neurons };
}

/** ตัวเดิมของแอป (ยังใช้อยู่จนกว่าจะย้ายจุดเรียกมาที่ transcribe หลังวัดผล) */
export async function runWhisper(env: Env, audio: ArrayBuffer, opts: { lang?: string } = {}): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[stt] ${audio.byteLength} bytes`;
  }
  const run = env.AI.run.bind(env.AI) as unknown as AiRun;
  if (opts.lang && WHISPER_LANG[opts.lang]) {
    // ภาษาของแอปใช้เป็นภาษาเสียง (กันไทยถูกถอดเป็นเวียดนาม) · ล้ม = ตกไปตัวเดิม
    try {
      return (await transcribe(run, new Uint8Array(audio), 0, { lang: opts.lang, variant: "turbo" })).text;
    } catch {
      /* ตกไปตัวเดิม */
    }
  }
  return (await transcribe(run, new Uint8Array(audio), 0, { variant: "legacy" })).text;
}
