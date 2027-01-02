/**
 * แปลข้อความแชท (#esport-translate) — ฟรีเท่านั้น
 * ลำดับ: (ก) Translator API ในเบราว์เซอร์ (on-device · ทำฝั่ง client) → (ข) Workers AI ผ่าน Worker เรา
 * #chat-translate-better: ตัวหลัก = engineOf(env) · ล้ม/คำแปลไม่ผ่านตัวตรวจ/โควตาใกล้เต็ม = ตกกลับ m2m100 (fast = บอกบนจอว่าแบบเร็ว)
 * ไม่แปล @mention · ลิงก์ · อีโมจิ · ชื่อเกม (แทนด้วยตัวยึดก่อนส่ง แล้วคืนค่าเดิม)
 */
import type { Env } from "../env";
import { utcDay } from "../usage";

export const FREE_NEURONS_PER_DAY = 10_000;
/** ตัวแปลหลัก · เปลี่ยนเมื่อมีผลวัดจาก eval/translate แล้วเท่านั้น (ผลล่าสุด eval/translate/RESULT.md) */
export const DEFAULT_ENGINE: Engine = "gemma4";
/** ใช้โควตาวันนี้ถึงเท่านี้ = เลิกใช้ตัวหลัก ใช้ m2m100 แทน (เหลือ 40% ให้ถอดเสียงตามเพดานเดิม) */
export const LLM_STOP_RATIO = 0.6;
const LLM_TIMEOUT_MS = 12_000;
export const MAX_CHARS = 500;
export const USER_DAILY_LIMIT = 200;
export const AUTO_STOP_RATIO = 0.8;

import { checkTranslation, ENGINES, isEngine, translateOnce, type AiRun, type Engine } from "./llm";
import { detectLang, protect, restore, UI_TO_LANG, type Lang } from "@/lib/translate-text";
export { detectLang, protect, restore, UI_TO_LANG, type Lang };

export const estimateNeurons = (input: string, output: string) => Math.ceil((((input.length + output.length) / 3) * ENGINES.m2m100.in) / 1e4) / 100;
/** ตัวแปลหลักที่ใช้อยู่ · var TRANSLATE_ENGINE=m2m100 = ปิดตัวใหม่ฉุกเฉิน */
export const engineOf = (env: Env): Engine => (isEngine(env.TRANSLATE_ENGINE) ? env.TRANSLATE_ENGINE : DEFAULT_ENGINE);

export type Translated = { text: string; neurons: number; engine: Engine; fast: boolean; /** ตัวหลักลองแล้วไม่ผ่านตัวตรวจ (ลองซ้ำก็ได้ผลเดิม) */ rejected: boolean };
/**
 * แปล 1 ข้อความ (ส่งให้โมเดลเฉพาะข้อความนั้น) · quotaRatio = โควตาที่ใช้ไปแล้ววันนี้ (0–1)
 * ไม่มีคำแปลที่ผ่านตัวตรวจเลย = TranslateRejected (พร้อม neurons ที่ใช้ไป)
 */
export class TranslateRejected extends Error {
  neurons: number;
  constructor(neurons: number) {
    super("translate_unsure");
    this.neurons = neurons;
  }
}
export async function translateText(env: Env, text: string, source: Lang, target: Lang, quotaRatio = 0): Promise<Translated> {
  const main = engineOf(env);
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    const out = `[${target}] ${text}`;
    const fast = main !== "m2m100" && quotaRatio >= LLM_STOP_RATIO;
    return { text: out, neurons: estimateNeurons(text, out), engine: fast ? "m2m100" : main, fast, rejected: false };
  }
  return translateWith(env.AI.run.bind(env.AI) as unknown as AiRun, main, text, source, target, quotaRatio);
}
export async function translateWith(run: AiRun, main: Engine, text: string, source: Lang, target: Lang, quotaRatio = 0): Promise<Translated> {
  let neurons = 0;
  let rejected = false;
  if (main !== "m2m100" && quotaRatio < LLM_STOP_RATIO) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const r = await Promise.race([
        translateOnce(run, main, text, source, target),
        new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("ai_timeout")), LLM_TIMEOUT_MS))),
      ]);
      neurons += r.neurons;
      const why = checkTranslation(text, r.text, target);
      if (!why) return { text: r.text, neurons, engine: main, fast: false, rejected };
      rejected = true;
      console.warn("translate rejected", main, why); // เหตุผลเท่านั้น ไม่มีข้อความ
    } catch (e) {
      console.warn("translate engine failed", main, e instanceof Error ? e.message.slice(0, 80) : "");
    } finally {
      clearTimeout(timer);
    }
  }
  const r = await translateOnce(run, "m2m100", text, source, target);
  neurons += r.neurons;
  if (checkTranslation(text, r.text, target)) throw new TranslateRejected(neurons);
  return { text: r.text, neurons, engine: "m2m100", fast: main !== "m2m100", rejected };
}

/** โควตาทั้งระบบวันนี้ */
export async function aiUsageToday(db: D1Database, now = Date.now()) {
  const r = await db.prepare("SELECT neurons, requests FROM ai_usage_daily WHERE day = ?").bind(utcDay(now)).first<{ neurons: number; requests: number }>();
  return { day: utcDay(now), neurons: r?.neurons ?? 0, requests: r?.requests ?? 0, limit: FREE_NEURONS_PER_DAY };
}
