/**
 * ถอดเสียงเป็นข้อความ (#esport-voice-transcribe-on · แก้คุณภาพ #esport-voice-ai-quality ขั้น 1)
 * Workers AI (ในเครือข่าย Cloudflare · ไม่ส่งเสียงออกนอก Cloudflare · ไม่เก็บไฟล์)
 * โมเดล: @cf/openai/whisper-large-v3-turbo — ส่ง language ตามภาษาแอป + vad_filter (ตัดช่วงเงียบก่อนถอด)
 * ค่าใช้จ่าย: 46.63 neurons/นาทีเสียง (ราคาประกาศของ turbo) → ตัวนับจริงดูใน /admin
 * เพดานเดิม: ≤ 40% ของ 10,000 neurons/วัน (≈ 86 นาทีเสียง/วันทั้งระบบ) · ≤ 10 นาที/คน/วัน
 * กันข้อความแต่งเอง: VAD → ตัด segment ที่โมเดลบอกว่าไม่ใช่เสียงพูด/วนซ้ำ → ตัดวลีที่ whisper ชอบแต่งตอนเงียบ (เฉพาะตอนความมั่นใจต่ำ)
 * error แยกรหัส: stt_busy (Cloudflare ปฏิเสธชั่วคราว) · stt_bad_audio (ไฟล์เสียงอ่านไม่ได้) · stt_failed (ลองซ้ำแล้วยังไม่ได้) · ai_not_configured
 */
import type { Env } from "../env";

export const STT_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const STT_NEURONS_PER_MIN = 46.63;
export const STT_SHARE = 0.4;
export const STT_USER_SECONDS = 10 * 60;
export const sttNeurons = (seconds: number) => Math.ceil((seconds / 60) * STT_NEURONS_PER_MIN * 100) / 100;

/** ภาษาแอป → รหัส whisper (ไม่รู้จัก = ให้โมเดลเดาเอง) */
export const WHISPER_LANG: Record<string, string> = { th: "th", lo: "lo", en: "en", "zh-Hans": "zh", zh: "zh", ko: "ko", vi: "vi" };

/**
 * คำศัพท์ของแอป (initial_prompt) ช่วยให้สะกดคำที่ใช้บ่อยถูก — เช่น "เปิดตัว" ถูกถอดเป็น "ตัวตัว" (เคสจริง 8 ธ.ค. CER 20%)
 * สั้นและเป็นคำสาธารณะของแอปเท่านั้น (repo สาธารณะ) · ใส่เฉพาะเมื่อรู้ภาษา (ไม่งั้นจะดึงภาษาของคำช่วยไปด้วย)
 * โมเดลอาจพ่นคำช่วยออกมาเองตอนเงียบ → ผลที่เป็นแค่คำช่วยล้วน = ว่าง (isPromptEcho)
 */
export const WHISPER_PROMPT: Record<string, string> = {
  th: "AaiixZ Arena เปิดตัว แชท ห้อง กลุ่ม เซิร์ฟเวอร์ ข้อความเสียง สติกเกอร์ เพื่อน เกม โทร วิดีโอคอล",
  lo: "AaiixZ Arena ເປີດຕົວ ແຊັດ ຫ້ອງ ກຸ່ມ ຂໍ້ຄວາມສຽງ ໝູ່ ເກມ ໂທ ກີບ ບາດ ວຽງຈັນ",
  en: "AaiixZ Arena launch, chat, room, group, server, voice message, sticker, friends, game, call.",
  zh: "AaiixZ Arena 发布 聊天 房间 群组 服务器 语音消息 表情 好友 游戏 通话",
  ko: "AaiixZ Arena 출시 채팅 방 그룹 서버 음성 메시지 스티커 친구 게임 통화",
  vi: "AaiixZ Arena ra mắt, trò chuyện, phòng, nhóm, máy chủ, tin nhắn thoại, nhãn dán, bạn bè, trò chơi, gọi.",
};
export function isPromptEcho(text: string, language?: string): boolean {
  const prompt = language ? WHISPER_PROMPT[language] : undefined;
  if (!prompt) return false;
  const words = new Set(bare(prompt).toLowerCase().split(" "));
  const got = bare(text).toLowerCase().split(" ").filter(Boolean);
  return got.length > 0 && got.every((w) => words.has(w)) && got.length >= 3;
}

export type SttCode = "stt_busy" | "stt_bad_audio" | "stt_failed" | "ai_not_configured";
export class SttError extends Error {
  constructor(public code: SttCode) {
    super(code);
  }
}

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

/** จัดกลุ่ม error ของ Workers AI: ชั่วคราว (ลองซ้ำได้) / ไฟล์เสียงเสีย / อื่น ๆ */
export function classifyAiError(e: unknown): "busy" | "bad_audio" | "other" {
  const m = String((e as Error)?.message ?? e).toLowerCase();
  if (/\b(429|500|502|503|504)\b|capacity|rate limit|too many|overloaded|timeout|timed out|network|internal|neurons/.test(m)) return "busy";
  if (/decode|invalid (audio|input)|unsupported|ffmpeg|format|corrupt/.test(m)) return "bad_audio";
  return "other";
}

/**
 * ถอดเสียง 1 คลิป · lang = ภาษาแอปของผู้พูด (ไม่รู้ = ให้โมเดลเดา) · ลองซ้ำ 1 ครั้งเมื่อ error ชั่วคราว/ผลผิดรูป
 * คืนข้อความที่กรองแล้ว ("" = ไม่มีเสียงพูด) · run = ตัวเรียกโมเดล (ใส่ในเทสต์)
 */
export async function runWhisper(env: Env, audio: ArrayBuffer, lang?: string | null, run?: (input: Record<string, unknown>) => Promise<unknown>): Promise<string> {
  if (!run && (env.AI_MOCK === "1" || !env.AI)) {
    if (env.AI_MOCK !== "1") throw new SttError("ai_not_configured");
    return `[stt] ${audio.byteLength} bytes`;
  }
  const call = run ?? ((input: Record<string, unknown>) => env.AI!.run(STT_MODEL as Parameters<NonNullable<Env["AI"]>["run"]>[0], input as never));
  const language = lang ? WHISPER_LANG[lang] : undefined;
  const prompt = language ? WHISPER_PROMPT[language] : undefined;
  const input: Record<string, unknown> = { audio: toBase64(new Uint8Array(audio)), task: "transcribe", vad_filter: true, condition_on_previous_text: false, ...(language ? { language } : {}), ...(prompt ? { initial_prompt: prompt } : {}) };
  let last: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = (await call(input)) as WhisperOut;
      if (typeof r?.text === "string") {
        const text = cleanWhisper(r);
        return isPromptEcho(text, language) ? "" : text;
      }
      last = new Error("bad_output");
    } catch (e) {
      last = e;
      if (classifyAiError(e) === "bad_audio") throw new SttError("stt_bad_audio");
    }
    console.error("stt_retry", attempt, String((last as Error)?.message ?? last).slice(0, 200));
    if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
  }
  throw new SttError(classifyAiError(last) === "busy" ? "stt_busy" : "stt_failed");
}
