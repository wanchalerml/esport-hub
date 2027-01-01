/**
 * คุยกับแอดมิน AI ด้วยเสียง (#esport-ai-voice · Kelvin 3 ธ.ค. 2569) — ฟรีเท่านั้น
 * - ฟัง: ถอดเสียงด้วยตัวเดิมของ #33 (Workers AI whisper · โควตาเดิม: ≤ 40% ของ 10,000 neurons/วัน · ≤ 10 นาที/คน/วัน รวมกับถอดเสียงในแชท)
 *   ไฟล์เสียงอยู่ในหน่วยความจำระหว่างถอดเท่านั้น ไม่บันทึกที่ไหน
 * - พูดตอบ: Workers AI MeloTTS (Cloudflare-hosted · คิด neurons ในโควตาฟรีเดิม · แพ็กเกจ Free เกินโควตา = ใช้ไม่ได้ ไม่เก็บเงิน) สำหรับ en/zh/ko
 *   ไทย/ลาว (MeloTTS ไม่มี) + เมื่อใช้โควตาวันนี้ ≥ 80% = ให้เบราว์เซอร์พูดเอง (speechSynthesis ในเครื่อง ฟรี) · ไม่ใช้ Aura/บริการเสียเงิน
 * - เสียงตอบใช้ข้อความเดียวกับคำตอบ AI (ผ่านตัวกันเดิมแล้ว) · Haiku ยังอยู่ในเพดาน $30 เดิม
 */
import { spokenLang } from "./speech-lang";
import { spokenNames } from "@/lib/assistant-name";
import { speakable as speakableText } from "@/lib/say";
import { requireActive } from "../authz";
import type { Ctx } from "../ctx";
import { AppError } from "../errors";
import { detectVoice } from "../files/detect";
import { loadSafetyLists, maskProfanity } from "../safety/filter";
import { first } from "../db";
import { aiUsageToday } from "../translate/core";
import { runWhisper, STT_SHARE, STT_USER_SECONDS, sttTurboNeurons } from "../translate/stt";
import { vocabFor } from "./stt-pairs";

export const TTS_MODEL = "@cf/myshell-ai/melotts";
/** ภาษาแอป → รหัสภาษา MeloTTS (ไทย/ลาวไม่มี = เบราว์เซอร์พูด) */
export const MELO_LANG: Record<string, string> = { en: "en", "zh-Hans": "zh", ko: "kr" };
/** ประมาณ neurons ต่อ 100 ตัวอักษร (เผื่อสูง · ตัวเลขจริงดูใน Cloudflare dashboard แล้วปรับ) */
export const TTS_NEURONS_PER_100 = 12;
export const TTS_OFF_RATIO = 0.8;
export const VOICE_MAX_SECONDS = 30;
export const VOICE_MAX_BYTES = 1_500_000;
export const TTS_MAX_CHARS = 600;

export const ttsNeurons = (chars: number) => Math.ceil((chars / 100) * TTS_NEURONS_PER_100 * 100) / 100;
const mock = (ctx: Ctx) => ctx.env.AI_MOCK === "1" && ctx.env.DEV_EMAIL_ECHO === "1";

/** สถานะเสียง: ภาษานี้ใช้ตัวไหนพูด · เหลือนาทีฟังวันนี้ */
export async function voiceStatus(ctx: Ctx, lang: string) {
  const uid = await requireActive(ctx);
  const usage = await aiUsageToday(ctx.db, ctx.now());
  const mine = (await ctx.db.prepare("SELECT seconds FROM stt_user_daily WHERE day = ? AND user_id = ?").bind(usage.day, uid).first<{ seconds: number }>())?.seconds ?? 0;
  const serverTts = !!MELO_LANG[lang] && usage.neurons < usage.limit * TTS_OFF_RATIO;
  return { tts: serverTts ? "workers-ai" : "browser", secondsLeft: Math.max(0, STT_USER_SECONDS - mine), quotaPct: Math.round((usage.neurons / usage.limit) * 100) };
}

/**
 * #kool-voice-short B1: คำศัพท์บริบทช่วยถอดเสียง (initial_prompt ของ whisper-large-v3-turbo) ในโหมดคุยกับผู้ช่วย
 * ลำดับ: คำ (ชื่อผู้ช่วย · ชื่อผู้ใช้ · คำแอป · คำที่ชุมชนแก้บ่อย) → ท้ายสุด = 2–3 ข้อความล่าสุดของเธรด (whisper เก็บท้าย prompt ไว้เมื่อยาวเกิน)
 * ส่งให้ Workers AI ตัวเดียวกับที่รับเสียงอยู่แล้ว (ไม่ออกนอก Cloudflare · ไม่เก็บ) · ยาวรวม ≤ STT_PROMPT_MAX
 */
export const STT_PROMPT_MAX = 450;
export const STT_APP_WORDS = ["Arena", "AaiixZ", "KOOL", "RRevX", "BTC", "Bitcoin", "Valorant", "Free Fire", "RoV", "LINE"];
const cleanWord = (w: string | null | undefined) => (w ?? "").replace(/[\p{C}<>\n]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 30);

export async function buildSttPrompt(ctx: Ctx, uid: string, threadId: string | null, lang: string): Promise<string> {
  const me = await first<{ display_name: string | null; asst: string | null }>(
    ctx.db,
    "SELECT p.display_name, (SELECT name FROM ai_assistant_prefs WHERE user_id = p.id) AS asst FROM profiles p WHERE p.id = ?",
    uid,
  ).catch(() => null);
  const words: string[] = [];
  for (const w of [cleanWord(me?.asst), cleanWord(me?.display_name), ...STT_APP_WORDS, ...(await vocabFor(ctx.db, lang)).map(cleanWord)]) if (w.length >= 2 && !words.includes(w)) words.push(w);
  let recent: string[] = [];
  if (threadId) {
    const rows = (await ctx.db.prepare("SELECT role, content FROM support_messages WHERE thread_id = ? AND role IN ('user', 'ai') ORDER BY created_at DESC LIMIT 3").bind(threadId).all<{ role: string; content: string }>().catch(() => null))?.results ?? [];
    recent = rows.reverse().map((m) => speakableText(m.content, 90)).filter(Boolean);
  }
  const tail = recent.length ? `. ${recent.join(" ")}` : "";
  const head = words.join(", ").slice(0, Math.max(40, STT_PROMPT_MAX - tail.length));
  return (head + tail).slice(0, STT_PROMPT_MAX);
}

/** ภาษาถอดเสียง (#stt-spoken-lang): ตั้งเอง → ข้อความที่พิมพ์เองกับผู้ช่วย → ภาษาเมนูจาก client → ภาษาโปรไฟล์ → ค่าเริ่มของแอป (ห้ามปล่อยให้เดาภาษาเอง) */
export async function sttLangFor(ctx: Ctx, uid: string, lang?: string | null): Promise<string> {
  const typed = (await ctx.db
    .prepare("SELECT m.content FROM support_messages m JOIN support_threads t ON t.id = m.thread_id WHERE t.user_id = ? AND m.role = 'user' AND m.spoken = 0 ORDER BY m.created_at DESC LIMIT 20")
    .bind(uid)
    .all<{ content: string }>()
    .catch(() => null))?.results ?? [];
  return spokenLang(ctx.db, uid, typed.map((m) => m.content), lang);
}

/** ถอดเสียงคำพูดในแชทแอดมิน AI (ไม่เก็บไฟล์) */
export async function transcribeSupport(ctx: Ctx, audio: ArrayBuffer, durMs: number, lang?: string | null) {
  const uid = await requireActive(ctx);
  const notice = await ctx.db.prepare("SELECT notice_at FROM support_threads WHERE user_id = ?").bind(uid).first<{ notice_at: number | null }>();
  if (!notice?.notice_at) throw new AppError("notice_required", 409);
  if (audio.byteLength === 0 || audio.byteLength > VOICE_MAX_BYTES) throw new AppError("file_too_large", 413);
  if (!speechFile(new Uint8Array(audio))) throw new AppError("unsupported_file", 415);
  const seconds = Math.max(1, Math.min(VOICE_MAX_SECONDS, Math.ceil((Number(durMs) || 0) / 1000)));
  const usage = await aiUsageToday(ctx.db, ctx.now());
  const stt = (await ctx.db.prepare("SELECT stt_neurons AS n FROM ai_usage_daily WHERE day = ?").bind(usage.day).first<{ n: number }>())?.n ?? 0;
  const cost = sttTurboNeurons(seconds); // คิดตามตัวแพงกว่าเสมอ (ตกไปตัวเดิมก็ไม่เกิน)
  if (usage.neurons + cost > usage.limit || stt + cost > usage.limit * STT_SHARE) throw new AppError("transcribe_quota", 429);
  const mine = (await ctx.db.prepare("SELECT seconds FROM stt_user_daily WHERE day = ? AND user_id = ?").bind(usage.day, uid).first<{ seconds: number }>())?.seconds ?? 0;
  if (mine + seconds > STT_USER_SECONDS) throw new AppError("transcribe_user_limit", 429);
  const sttLang = await sttLangFor(ctx, uid, lang);
  const prompt = mock(ctx) ? undefined : await buildSttPrompt(ctx, uid, (await ctx.db.prepare("SELECT id FROM support_threads WHERE user_id = ?").bind(uid).first<{ id: string }>())?.id ?? null, sttLang);
  const raw = mock(ctx) ? "สวัสดีครับ" : await runWhisper(ctx.env, audio, { lang: sttLang, prompt: prompt || undefined });
  await ctx.db.batch([
    ctx.db.prepare("INSERT INTO ai_usage_daily (day, neurons, requests, stt_neurons) VALUES (?1, ?2, 1, ?2) ON CONFLICT (day) DO UPDATE SET neurons = neurons + ?2, requests = requests + 1, stt_neurons = stt_neurons + ?2").bind(usage.day, cost),
    ctx.db.prepare("INSERT INTO stt_user_daily (day, user_id, seconds) VALUES (?, ?, ?) ON CONFLICT (day, user_id) DO UPDATE SET seconds = seconds + excluded.seconds").bind(usage.day, uid, seconds),
  ]);
  const text = maskProfanity(raw.trim().slice(0, 1000), (await loadSafetyLists(ctx.db, ctx.now())).words).text;
  return { text, seconds };
}

/**
 * #ai-composer-same: เสียงที่ส่งให้ผู้ช่วย = ไมค์ (webm/ogg/m4a) หรือไฟล์เสียงจากแผ่น + (เพิ่ม mp3)
 * ข้อความเสียงในห้องแชทยังใช้ detectVoice ตัวเดิม (ไม่รับ mp3) · ไฟล์นี้ถอดแล้วทิ้ง ไม่เก็บ
 */
export function speechFile(b: Uint8Array): "webm" | "ogg" | "m4a" | "mp3" | "wav" | null {
  const v = detectVoice(b);
  if (v) return v;
  if (b.length < 32) return null;
  // #kool-voice-short2: คลิปพูดแทรกที่ตัดหัวแล้ว (WAV 16-bit จากเบราว์เซอร์) · RIFF....WAVEfmt
  if (b.length > 44 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45) return "wav";
  let off = 0;
  // ID3v2: "ID3" + เวอร์ชัน 2 ไบต์ + flags + ขนาด synchsafe 4 ไบต์
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) off = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
  if (off + 4 > b.length) return null;
  // MPEG audio frame sync 11 บิต · layer III · bitrate/samplerate ไม่ใช่ค่าสงวน
  const [h0, h1, h2] = [b[off], b[off + 1], b[off + 2]];
  if (h0 !== 0xff || (h1 & 0xe0) !== 0xe0 || (h1 & 0x06) !== 0x02) return null;
  if ((h2 & 0xf0) === 0xf0 || (h2 & 0xf0) === 0 || (h2 & 0x0c) === 0x0c) return null;
  return "mp3";
}

/** ข้อความสำหรับพูด: ตัดลิงก์/แหล่งที่มา/อีโมจิ (ตัวเดียวกับหน้าเว็บ · src/lib/say.ts) */
export const speakable = (text: string): string => spokenNames(speakableText(text, TTS_MAX_CHARS));

/** WAV เงียบ 0.4 วิ (ตัวจำลองใน dev/E2E) */
function silentWav(ms = 400): Uint8Array {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const b = new Uint8Array(44 + n);
  const v = new DataView(b.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, n, true);
  b.fill(128, 44);
  return b;
}

/**
 * เสียงตอบ: คืนไฟล์เสียง (Workers AI) หรือ null = ให้เบราว์เซอร์พูดเอง (ไทย/ลาว · โควตา ≥ 80% · โมเดลล้ม)
 */
export async function ttsSupport(ctx: Ctx, input: { text?: string; lang?: string }): Promise<{ audio: Uint8Array; type: string } | null> {
  await requireActive(ctx);
  const lang = String(input.lang ?? "");
  const text = speakable(String(input.text ?? ""));
  if (!text) throw new AppError("empty");
  const melo = MELO_LANG[lang];
  if (!melo) return null;
  const usage = await aiUsageToday(ctx.db, ctx.now());
  const cost = ttsNeurons(text.length);
  if (usage.neurons + cost >= usage.limit * TTS_OFF_RATIO) return null;
  let audio: Uint8Array;
  let type = "audio/mpeg";
  if (mock(ctx)) {
    audio = silentWav();
    type = "audio/wav";
  } else {
    if (!ctx.env.AI) return null;
    try {
      const r = (await ctx.env.AI.run(TTS_MODEL as never, { prompt: text, lang: melo } as never)) as Uint8Array | { audio?: string };
      if (r instanceof Uint8Array) audio = r;
      else if (r && typeof r.audio === "string") audio = Uint8Array.from(atob(r.audio), (c) => c.charCodeAt(0));
      else return null;
    } catch {
      return null; // โมเดลล้ม/ภาษาไม่รองรับ = เบราว์เซอร์พูดแทน
    }
  }
  await ctx.db.prepare("INSERT INTO ai_usage_daily (day, neurons, requests) VALUES (?1, ?2, 1) ON CONFLICT (day) DO UPDATE SET neurons = neurons + ?2, requests = requests + 1").bind(usage.day, cost).run();
  return { audio, type };
}
